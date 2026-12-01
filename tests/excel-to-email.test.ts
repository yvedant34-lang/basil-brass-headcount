import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VirtualClock } from "@/domain/clock";
import type { Deps } from "@/engine/deps";
import { MemoryStore } from "@/engine/memoryStore";
import type { Store } from "@/engine/store";
import { runTick } from "@/engine/tick";
import { handleUpload } from "@/engine/upload";
import { makeClassifier } from "@/llm/classify";
import { replyAddress } from "@/mail/address";
import { MemoryMail } from "@/sim/memoryMail";
import { RECORDED } from "@/sim/fixtures";
import { MAILBOX, pgStore, START, TEMPLATE, xlsx } from "./helpers";

/** Uploads a real workbook and runs the clock in half minutes, as the live schedule does. */
async function run(store: Store, file: Uint8Array, replies: { at: number; code: string; text: string }[] = [], slowSendSeconds = 0) {
  const clock = new VirtualClock(START);
  const mail = new MemoryMail(clock);
  const deps: Deps = { store, mailer: mail, inbox: mail, clock, mailboxUser: MAILBOX, dailySendLimit: 100_000, elapsed: () => 0, classify: makeClassifier(async (t) => JSON.stringify(RECORDED[t] ?? null)) };
  const out = await handleUpload(deps, file);
  if (out.status !== "accepted") throw new Error(JSON.stringify(out));
  clock.advanceMinutes(slowSendSeconds / 60);
  for (let half = 0; half <= (out.windowMinutes + 25) * 2; half++) {
    for (const r of replies.filter((x) => x.at * 2 === half)) {
      const g = (await store.guests(out.eventId)).find((x) => x.code === r.code)!;
      mail.deliver({ from: g.email, text: r.text, recipients: [replyAddress(MAILBOX, g.token)] });
    }
    await runTick(deps);
    if ((await store.getEvent(out.eventId))!.status === "closed") break;
    clock.advanceMinutes(0.5);
  }
  const t0 = (await store.getEvent(out.eventId))!.t0!;
  const minute = (d: Date) => (d.getTime() - t0.getTime()) / 60_000;
  return { out, mail, t0, sent: mail.sent.map((m) => ({ at: minute(m.at), to: m.to, subject: m.subject, text: m.text })), event: (await store.getEvent(out.eventId))!, guests: await store.guests(out.eventId) };
}
const event = (o: { capacity?: number; gap: number; window: number; host?: string; code?: string; name?: string }) => [[o.code ?? "EV-77", o.name ?? "Board Offsite", o.capacity ?? 30, o.host ?? "boss@hostmail.in", o.gap, o.window]];
const G = (n: number, vip = "No") => [`G${String(n).padStart(3, "0")}`, `Guest ${n}`, `guest${n}@mail.in`, vip];

describe.each<[string, () => Promise<Store>]>([["memory", async () => new MemoryStore()], ["postgres", pgStore]])("the Excel values decide everything, on the %s store", (_n, make) => {
  it("the real template: 15 minute gap and 45 minute window are kept to the minute", async () => {
    const r = await run(await make(), readFileSync(TEMPLATE));
    expect(r.event).toMatchObject({ code: "EV-01", name: "Annual Client Dinner", capacity: 60, hostEmail: "host@example.com", gapMinutes: 15, windowMinutes: 45 });
    expect(r.sent.map((s) => [s.at, s.to, s.subject])).toEqual([
      [0, "neha.joshi@example.com", "[EV-01] You're invited: Annual Client Dinner. Please reply"],
      [15, "neha.joshi@example.com", "[EV-01] Reminder: please reply for Annual Client Dinner"],
      [30, "neha.joshi@example.com", "[EV-01] Reminder: please reply for Annual Client Dinner"],
      [45, "host@example.com", "[EV-01] ESCALATION [G001]"],
      [45, "host@example.com", "[EV-01] Final headcount"],
    ]);
    expect(r.event.closeAt!.getTime() - r.t0.getTime()).toBe(45 * 60_000);
  });

  // gap, window, minutes at which reminders must leave
  it.each([
    [3, 15, [3, 6]], [1, 10, [1, 2]], [10, 30, [10, 20]], [10, 20, [10]], [10, 21, [10, 20]], [15, 45, [15, 30]], [20, 90, [20, 40]],
    [30, 60, [30]], [45, 45, []], [60, 45, []], [44, 45, [44]], [50, 120, [50, 100]], [7, 14, [7]], [7, 15, [7, 14]], [100, 240, [100, 200]],
  ] as const)("gap %i, window %i: reminders at %j, close at the window", async (gap, window, due) => {
    const r = await run(await make(), await xlsx({ guests: [G(1), G(2)], event: event({ gap, window }) }));
    for (const to of ["guest1@mail.in", "guest2@mail.in"]) {
      expect(r.sent.filter((s) => s.to === to).map((s) => s.at)).toEqual([0, ...due]);
    }
    expect(r.sent.filter((s) => s.subject === "[EV-77] Final headcount").map((s) => s.at)).toEqual([window]);
  });

  it("the live run file: five guests at one inbox, opt out last, exact result and times", async () => {
    const me = "me@inbox.in";
    const file = await xlsx({ guests: [["G001", "a", me, "No"], ["G002", "b", me, "No"], ["G003", "c", me, "No"], ["G004", "d", me, "No"], ["G005", "e", me, "Yes"]], event: event({ code: "LIVE", gap: 3, window: 15, capacity: 10, host: me }) });
    const r = await run(await make(), file, [{ at: 1, code: "G001", text: "Yes, will bring my wife. She's vegetarian." }, { at: 1, code: "G002", text: "Can't make it, sorry." }, { at: 1.5, code: "G003", text: "maybe, let me check" }, { at: 4, code: "G003", text: "haan aa raha hoon, akela" }, { at: 7, code: "G004", text: "Please stop emailing me." }]);
    const host = r.sent.filter((s) => /ESCALATION|Final/.test(s.subject));
    expect(host.map((s) => [s.at, s.subject])).toEqual([[15, "[LIVE] ESCALATION [G005]"], [15, "[LIVE] Final headcount"]]);
    expect(host[1]!.text).toBe("G001 | ATTENDING | 2\nG002 | DECLINED | 0\nG003 | ATTENDING | 1\nG004 | DECLINED | 0\nG005 | NO_REPLY | 0\n\nTOTAL HEADCOUNT | 3\nDIETARY | vegetarian | 1\nDIETARY | no requirement given | 2");
    expect(r.sent.filter((s) => s.subject.includes("Quick check"))).toHaveLength(1);
  });

  it("the window counts from the first invite, not from the upload", async () => {
    const r = await run(await make(), await xlsx({ guests: [G(1)], event: event({ gap: 5, window: 20 }) }), [], 150);
    expect(r.t0.getTime() - START.getTime()).toBe(150_000);
    expect(r.sent.map((s) => s.at)).toEqual([0, 5, 10, 20]);
  });

  it("a reply just before the close counts and one just after does not", async () => {
    const r = await run(await make(), await xlsx({ guests: [G(1), G(2)], event: event({ gap: 30, window: 20 }) }), [{ at: 19.5, code: "G001", text: "Yes, coming with my husband." }, { at: 20, code: "G002", text: "Yes, coming with my husband." }]);
    expect(r.sent.at(-1)!.text).toContain("G001 | ATTENDING | 2\nG002 | NO_REPLY | 0");
  });

  it("a reply stops that guest's reminders and nobody else's", async () => {
    const r = await run(await make(), await xlsx({ guests: [G(1), G(2)], event: event({ gap: 10, window: 40 }) }), [{ at: 12, code: "G001", text: "Can't make it, sorry." }]);
    expect(r.sent.filter((s) => s.to === "guest1@mail.in").map((s) => s.at)).toEqual([0, 10]);
    expect(r.sent.filter((s) => s.to === "guest2@mail.in").map((s) => s.at)).toEqual([0, 10, 20]);
  });

  it("venue_capacity, vip, host_email, event_id, event_name, guest IDs and roster order all come from the file", async () => {
    const file = await xlsx({
      guests: [["Z9", "Last First", "z9@mail.in", "No"], ["A1", "Vip Two", "a1@mail.in", "TRUE"], ["M5", "Mid", "m5@mail.in", "n"]],
      event: event({ code: "PUNE/7", name: "Diwali Dinner", capacity: 3, host: "Asha.Host@mail.in", gap: 30, window: 25 }),
    });
    const r = await run(await make(), file, [{ at: 2, code: "Z9", text: "Yes, coming with my husband." }, { at: 9, code: "A1", text: "Yes, will bring my wife. She's vegetarian." }, { at: 11, code: "M5", text: "haan aa raha hoon, akela" }]);
    const host = r.sent.filter((s) => s.to === "Asha.Host@mail.in");
    expect(host.map((s) => s.subject)).toEqual(["[PUNE/7] Final headcount"]);
    expect(host[0]!.text).toBe("Z9 | WAITLISTED | 0\nA1 | ATTENDING | 2\nM5 | ATTENDING | 1\n\nTOTAL HEADCOUNT | 3\nDIETARY | vegetarian | 1\nDIETARY | no requirement given | 2");
    expect(r.sent.filter((s) => s.subject.includes("waitlist")).map((s) => s.to)).toEqual(["z9@mail.in"]);
    expect(r.sent.every((s) => s.subject.startsWith("[PUNE/7] "))).toBe(true);
    expect(r.sent[0]!.text).toContain("Dear Last First,");
    expect(r.sent[0]!.text).toContain("Diwali Dinner");
  });

  it("every guest in a 120 row file is invited once, at the address in their row", async () => {
    const guests = Array.from({ length: 120 }, (_, i) => G(i + 1, i % 10 ? "No" : "Yes"));
    const r = await run(await make(), await xlsx({ guests, event: event({ gap: 60, window: 30, capacity: 120 }) }));
    expect(r.sent.filter((s) => s.subject.includes("invited")).map((s) => s.to).sort()).toEqual(guests.map((g) => g[2]).sort());
    expect(r.sent.filter((s) => s.subject.includes("ESCALATION"))).toHaveLength(12);
    expect(r.sent.at(-1)!.text.split("\n").slice(0, 120).map((l) => l.split(" | ")[0])).toEqual(guests.map((g) => g[0]));
  }, 120_000);

  it("two events running at the same time each keep their own gap and window", async () => {
    const store = await make();
    const clock = new VirtualClock(START);
    const mail = new MemoryMail(clock);
    const deps: Deps = { store, mailer: mail, inbox: mail, clock, mailboxUser: MAILBOX, dailySendLimit: 100_000, elapsed: () => 0, classify: async () => ({ result: null, raw: "", attempts: 1 }) };
    for (const [code, n, gap, window] of [["EV-A", 1, 4, 12], ["EV-B", 2, 9, 25]] as const) expect((await handleUpload(deps, await xlsx({ guests: [G(n)], event: event({ code, gap, window, host: `${code}@mail.in` }) }))).status).toBe("accepted");
    for (let half = 0; half <= 60; half++) { await runTick(deps); clock.advanceMinutes(0.5); }
    const times = (code: string) => mail.sent.filter((m) => m.subject.startsWith(`[${code}]`)).map((m) => (m.at.getTime() - START.getTime()) / 60_000);
    expect(times("EV-A")).toEqual([0, 4, 8, 12]);
    expect(times("EV-B")).toEqual([0, 9, 18, 25]);
  });
});
