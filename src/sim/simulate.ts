import { VirtualClock } from "@/domain/clock";
import { countAllergies } from "@/domain/dietary";
import { seatedPeople } from "@/domain/headcount";
import { guestBody, subjectFor } from "@/domain/emails";
import type { Deps } from "@/engine/deps";
import { MemoryStore } from "@/engine/memoryStore";
import { runTick } from "@/engine/tick";
import { makeClassifier, ProviderUnavailable } from "@/llm/classify";
import { replyAddress } from "@/mail/address";
import { RECORDED } from "./fixtures";
import { MemoryMail } from "./memoryMail";
import type { Scenario } from "./scenarios";

export interface SimEntry { minute: number; direction: "out" | "in" | "state"; title: string; to: string; body: string }
export interface SimResult {
  entries: SimEntry[];
  finalSubject: string; finalBody: string;
  guests: { code: string; name: string; vip: boolean; status: string; seats: number; remindersSent: number }[];
  seatsUsed: number; capacity: number; allergies: [string, number][]; emailsSent: number;
}

const START = new Date("2026-12-01T12:30:00.000Z");
const HOST = "host@example.com";
const MAILBOX = "rsvp@example.test";

/** A full event in memory, through the same tick the live system runs. */
export async function simulate(s: Scenario, o: { store?: MemoryStore; start?: Date; stopAt?: number } = {}): Promise<SimResult> {
  const clock = new VirtualClock(o.start ?? START);
  const mail = new MemoryMail(clock);
  const store = o.store ?? new MemoryStore();
  let minute = 0;
  const deps: Deps = {
    store, mailer: mail, inbox: mail, clock, mailboxUser: MAILBOX, dailySendLimit: 10_000, elapsed: () => 0,
    classify: makeClassifier(async (reply) => {
      if (s.modelOutage && minute >= s.modelOutage[0] && minute < s.modelOutage[1]) throw new ProviderUnavailable("simulated outage");
      return JSON.stringify(RECORDED[reply] ?? null);
    }),
  };
  const email = (code: string) => `${code.toLowerCase()}@example.com`;
  const event = await store.createEvent({ ...s.event, hostEmail: HOST, status: "running", fileHash: "simulated", createdAt: clock.now() },
    s.guests.map((g, position) => ({ ...g, position, email: email(g.code), token: `${s.id.replace(/[^a-z0-9]/g, "")}${position}` })),
    (ev, gs) => gs.map((g) => ({ eventId: ev.id, guestId: g.id, kind: "invite", recipient: g.email, subject: subjectFor("invite", ev), body: guestBody("invite", ev, g) })));
  const tokens = new Map((await store.guests(event.id)).map((g) => [g.code, g.token]));

  const entries: SimEntry[] = [];
  let sentSeen = 0;
  let auditSeen = 0;
  for (; minute <= (o.stopAt ?? s.event.windowMinutes + 20); minute++) {
    for (const r of s.replies.filter((x) => x.minute === minute)) {
      const from = r.bounce ? "mailer-daemon@example.com" : email(r.guest);
      mail.deliver({
        from, text: r.text, recipients: [r.bounce ? MAILBOX : replyAddress(MAILBOX, tokens.get(r.guest)!)],
        subject: r.bounce ? "Delivery Status Notification (Failure)" : r.auto ? "Automatic reply" : `Re: ${subjectFor("invite", event)}`,
        headers: r.bounce ? { "x-failed-recipients": email(r.guest) } : r.auto ? { "auto-submitted": "auto-replied" } : {},
      });
      entries.push({ minute, direction: "in", title: r.bounce ? `Bounce for ${r.guest}` : r.auto ? `Auto reply from ${r.guest}` : `Reply from ${r.guest}`, to: r.guest, body: r.text || "Delivery failed" });
    }
    await runTick(deps);
    const audit = await store.auditLog(event.id);
    const codes = new Map((await store.guests(event.id)).map((g) => [g.id, g.code]));
    for (const a of audit.slice(auditSeen)) if (a.guestId) entries.push({ minute, direction: "state", title: `${codes.get(a.guestId)}: ${a.change}`, to: codes.get(a.guestId)!, body: a.reason });
    auditSeen = audit.length;
    for (const m of mail.sent.slice(sentSeen)) entries.push({ minute, direction: "out", title: m.subject, to: m.to, body: m.text });
    sentSeen = mail.sent.length;
    if ((await store.getEvent(event.id))!.status === "closed") break;
    clock.advanceMinutes(1);
  }
  const guests = await store.guests(event.id);
  const final = mail.sent.find((m) => m.subject === subjectFor("final_headcount", event));
  return {
    entries, finalSubject: final?.subject ?? "", finalBody: final?.text ?? "",
    guests: guests.map((g) => ({ code: g.code, name: g.name, vip: g.vip, status: g.finalStatus ?? g.status, seats: g.seats, remindersSent: g.remindersSent })),
    seatsUsed: guests.reduce((n, g) => n + g.seats, 0), capacity: s.event.capacity, allergies: countAllergies(seatedPeople(guests)), emailsSent: mail.sent.length,
  };
}
