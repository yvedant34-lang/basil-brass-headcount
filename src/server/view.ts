import "server-only";
import { addMinutes } from "@/domain/clock";
import { allocateSeats } from "@/domain/allocate";
import { countAllergies, countDietary, dietaryLabel } from "@/domain/dietary";
import { subjectFor } from "@/domain/emails";
import { finalHeadcountBody, seatedPeople } from "@/domain/headcount";
import type { GuestRow } from "@/domain/types";
import type { Store } from "@/engine/store";
import { nextAction } from "@/engine/tick";
import { clockTime, dayTime } from "./format";

export const STATUS_WORDS: Record<string, string> = { INVITED: "No reply yet", UNCLEAR: "Unclear", ATTENDING: "Attending", DECLINED: "Declined", OPTED_OUT: "Opted out", WAITLISTED: "Waitlisted", NO_REPLY: "No reply" };
const KIND_WORDS: Record<string, string> = { invite: "Invite", reminder_1: "Reminder 1", reminder_2: "Reminder 2", clarification: "Clarification", waitlist: "Waitlist notice", final_headcount: "Final headcount", escalation: "Escalation to host", rejection: "Rejection", reply: "Reply", auto_reply: "Auto reply", bounce: "Bounce", unmatched: "Unmatched", late_reply: "Late reply" };
const STATE_WORDS: Record<string, string> = { queued: "queued", sending: "sending", sent: "sent", failed: "failed", cancelled: "not sent", pending: "waiting to be read", processed: "read", received: "received" };

export interface TimelineItem { at: string; sort: number; type: "out" | "in" | "state"; title: string; detail: string }
export interface GuestView {
  id: string; code: string; name: string; email: string; vip: boolean; status: string; statusKey: string; party: number; seats: number;
  food: { who: string; diet: string; allergies: string[]; words: string }[]; next: string; nextAt: string; review: string | null; timeline: TimelineItem[];
}
export interface EventView {
  id: string; code: string; name: string; status: string; capacity: number; hostEmail: string; gap: number; window: number; createdAt: string;
  opensAt: string; reminders: string; closesAt: string; closeAtIso: string | null; hold: string | null; archived: boolean; neverStarted: boolean;
  requested: number; counts: [string, number][]; projection: { seated: number; waitlisted: number; noReply: number; silentVips: string[]; diet: [string, number][]; allergies: [string, number][]; label: string };
  allergyWatch: { code: string; who: string; allergies: string[]; words: string }[];
  guests: GuestView[]; finalSubject: string; finalBody: string | null; failed: { title: string; to: string; error: string }[];
  hostMail: { title: string; state: string; at: string }[]; waitingReplies: number; sentCount: number;
}

const who = (g: GuestRow, i: number) => (i === 0 ? g.name || g.code : `Guest of ${g.name || g.code} (${i})`);

export async function eventView(store: Store, id: string): Promise<EventView | null> {
  const e = await store.getEvent(id);
  if (!e) return null;
  const [guests, messages, classes, audit] = await Promise.all([store.guests(id), store.messages(id), store.classifications(id), store.auditLog(id)]);
  const closed = e.status === "closing" || e.status === "closed";
  // The same allocator the close uses, so the projection cannot disagree with the result.
  const projected = allocateSeats(guests, e.capacity);
  const view = guests.map((g) => (closed ? g : { ...g, ...projected.get(g.id)! }));
  const seated = seatedPeople(view);
  const statusKey = (g: GuestRow) => (closed && g.finalStatus ? (g.status === "OPTED_OUT" ? "OPTED_OUT" : g.finalStatus) : g.status);
  const counts = new Map<string, number>();
  for (const g of guests) counts.set(statusKey(g), (counts.get(statusKey(g)) ?? 0) + 1);
  const byMessage = new Map(classes.map((c) => [c.messageId, c]));

  const timeline = (g: GuestRow): TimelineItem[] => [
    ...messages.filter((m) => m.guestId === g.id).map((m): TimelineItem => {
      const at = m.sentAt ?? m.createdAt;
      const c = byMessage.get(m.id);
      const read = c ? `Read as: ${c.rule}${c.confidence === null ? "" : ` (confidence ${c.confidence.toFixed(2)})`}` : m.error ?? "";
      return m.direction === "out"
        ? { at: dayTime(at), sort: at.getTime(), type: "out", title: `${KIND_WORDS[m.kind]}: ${STATE_WORDS[m.state]}`, detail: m.error ?? "" }
        : { at: dayTime(at), sort: at.getTime(), type: "in", title: `${KIND_WORDS[m.kind]}: "${(c?.strippedText || m.body).slice(0, 400)}"`, detail: read };
    }),
    ...audit.filter((a) => a.guestId === g.id).map((a): TimelineItem => ({ at: dayTime(a.at), sort: a.at.getTime() + 0.5, type: "state", title: a.change, detail: a.reason })),
  ].sort((a, b) => a.sort - b.sort);

  const allergyWatch = guests.flatMap((g) => g.people.map((p, i) => ({ code: g.code, who: who(g, i), allergies: p.allergies, words: p.words }))).filter((x) => x.allergies.length);
  const final = messages.find((m) => m.direction === "out" && m.kind === "final_headcount");
  const order = ["ATTENDING", "WAITLISTED", "UNCLEAR", "INVITED", "NO_REPLY", "DECLINED", "OPTED_OUT"];

  return {
    id: e.id, code: e.code, name: e.name, status: e.status, capacity: e.capacity, hostEmail: e.hostEmail, gap: e.gapMinutes, window: e.windowMinutes,
    createdAt: dayTime(e.createdAt), opensAt: clockTime(e.t0),
    reminders: [1, 2].map((n) => e.t0 && addMinutes(e.t0, e.gapMinutes * n)).filter((d): d is Date => !!d && !!e.closeAt && d < e.closeAt).map(clockTime).join(" and ") || (e.t0 ? "None fit in the window" : "After the first invite"), closesAt: dayTime(e.closeAt), closeAtIso: e.closeAt?.toISOString() ?? null, hold: e.holdReason, archived: !!e.archivedAt,
    neverStarted: e.status === "running" && !e.t0 && messages.some((m) => m.state === "failed") && !messages.some((m) => m.direction === "out" && (m.state === "queued" || m.state === "sending")),
    requested: guests.filter((g) => g.status === "ATTENDING").reduce((n, g) => n + g.people.length, 0),
    counts: order.filter((k) => counts.has(k)).map((k) => [STATUS_WORDS[k]!, counts.get(k)!]),
    projection: {
      label: closed ? "Final result" : "If it closed now", seated: view.reduce((n, g) => n + g.seats, 0), waitlisted: view.filter((g) => g.finalStatus === "WAITLISTED").length,
      noReply: view.filter((g) => g.finalStatus === "NO_REPLY").length, silentVips: view.filter((g) => g.vip && g.finalStatus === "NO_REPLY").map((g) => g.code),
      diet: countDietary(seated), allergies: countAllergies(seated),
    },
    allergyWatch,
    guests: view.map((g) => {
      const n = nextAction(e, g);
      const key = statusKey(g);
      return {
        id: g.id, code: g.code, name: g.name, email: g.email, vip: g.vip, status: STATUS_WORDS[key]!, statusKey: key, party: g.status === "ATTENDING" ? g.people.length : 0, seats: closed ? g.seats : 0,
        food: g.status === "ATTENDING" ? g.people.map((p, i) => ({ who: who(g, i), diet: dietaryLabel(p), allergies: p.allergies, words: p.words })) : [],
        next: n.what, nextAt: clockTime(n.at), review: g.reviewNote, timeline: timeline(g),
      };
    }),
    finalSubject: subjectFor("final_headcount", e), finalBody: final?.body ?? (closed && !e.holdReason ? finalHeadcountBody(guests) : null),
    failed: messages.filter((m) => m.state === "failed").map((m) => ({ title: KIND_WORDS[m.kind]!, to: m.recipient, error: m.error ?? "" })),
    hostMail: messages.filter((m) => ["final_headcount", "escalation", "rejection"].includes(m.kind)).map((m) => ({ title: m.subject, state: STATE_WORDS[m.state]!, at: dayTime(m.sentAt) })),
    waitingReplies: messages.filter((m) => m.state === "pending").length, sentCount: messages.filter((m) => m.state === "sent").length,
  };
}
