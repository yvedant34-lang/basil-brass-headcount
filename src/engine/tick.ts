import { addMinutes } from "@/domain/clock";
import { CLOSE_GRACE_MINUTES, TICK_BUDGET_MS } from "@/domain/constants";
import { guestBody, subjectFor } from "@/domain/emails";
import { canSend } from "@/domain/policy";
import { GUEST_KINDS, type EventRow, type GuestEmailKind } from "@/domain/types";
import { computeClose } from "./close";
import type { Deps } from "./deps";
import { readInbox, readReplies } from "./inbound";
import { deliver, messageIdFor, policyView, usedLast24h } from "./send";

export interface TickReport { ran: boolean; inboxRead: boolean; repliesRead: number; repliesWaiting: number; closed: string[]; queued: number; sent: number; problems: string[] }

const BATCH = 5;
const STUCK_AFTER_MINUTES = 3;
/** After an event closes, late replies are still logged for this long. Then the inbox is left alone. */
const INBOX_WATCH_MINUTES = 48 * 60;

/** One heartbeat of the whole system. Safe to call as often as you like, from as many places as you like. */
export async function runTick(deps: Deps): Promise<TickReport> {
  const report: TickReport = { ran: true, inboxRead: false, repliesRead: 0, repliesWaiting: 0, closed: [], queued: 0, sent: 0, problems: [] };
  const ran = await deps.store.withLease("tick", 55_000, deps.clock.now(), async () => {
    const pollStarted = deps.clock.now();
    const recent = (await deps.store.listEvents()).some((e) => e.status === "running" || e.status === "closing" || e.createdAt > addMinutes(pollStarted, -INBOX_WATCH_MINUTES));
    // Replies first, so nobody who has just answered is reminded.
    try { report.inboxRead = recent ? await readInbox(deps, 8_000) : true; } catch (e) { report.problems.push(`inbox: ${msg(e)}`); }
    if (report.inboxRead) await deps.store.setState("inbox_read", pollStarted);
    try { await readFailures(deps); } catch (e) { report.problems.push(`delivery reports: ${msg(e)}`); }
    const replies = await readReplies(deps, 14_000);
    report.repliesRead = replies.processed;
    report.repliesWaiting = replies.waiting;
    if (replies.error) report.problems.push(`reply reading: ${replies.error}`);

    report.closed = await closeDue(deps);
    report.queued = await queueDue(deps);
    await recoverStuck(deps, report);
    await drainQueue(deps, report);
    await finishClosing(deps);
    await deps.store.setState("last_tick", deps.clock.now());
    return true;
  });
  return ran ? report : { ...report, ran: false };
}
const msg = (e: unknown) => (e instanceof Error ? e.message.slice(0, 200) : "unknown error");

/** Bounces, where the provider reports them instead of mailing them. */
async function readFailures(deps: Deps): Promise<void> {
  const live = await deps.store.liveEvents();
  if (!deps.inbox.failures || !live.length) return;
  const since = new Date(Math.min(...live.map((e) => e.createdAt.getTime())));
  for (const f of await deps.inbox.failures(since)) {
    const m = await deps.store.outboundByMessageIds(f.messageIds);
    if (!m || !live.some((e) => e.id === m.eventId)) continue;
    if (m.guestId && (GUEST_KINDS as readonly string[]).includes(m.kind)) await deps.store.markUnreachable(m.guestId, f.reason, deps.clock.now());
    else if (m.state === "sent") await deps.store.setMessage(m.id, { state: "failed", error: f.reason });
  }
}

async function closeDue(deps: Deps): Promise<string[]> {
  const { store, clock } = deps;
  const now = clock.now();
  const closed: string[] = [];
  for (const e of await store.liveEvents()) {
    if (e.status !== "running" || !e.closeAt || now < e.closeAt) continue;
    const pending = new Set((await store.pendingReplies()).filter((m) => m.eventId === e.id).map((m) => m.guestId!));
    const inboxReadAt = await store.getState("inbox_read");
    const caughtUp = pending.size === 0 && !!inboxReadAt && inboxReadAt >= e.closeAt;
    // An outage must not turn a yes that arrived in time into silence.
    if (!caughtUp && now < addMinutes(e.closeAt, CLOSE_GRACE_MINUTES)) continue;
    if (await store.closeEvent(e.id, now, (ev, gs) => computeClose(ev, gs, now, pending))) closed.push(e.code);
  }
  return closed;
}

const FOLLOW_UPS: GuestEmailKind[] = ["reminder_1", "reminder_2"];
async function queueDue(deps: Deps): Promise<number> {
  const { store, clock } = deps;
  const now = clock.now();
  const unread = new Set((await store.pendingReplies()).map((m) => m.guestId!));
  let queued = 0;
  for (const e of await store.liveEvents()) {
    if (e.status !== "running") continue;
    const guests = await store.guests(e.id);
    for (const g of guests) for (const kind of FOLLOW_UPS) {
      if (!canSend(policyView(g, e, guests, unread), kind, now).ok) continue;
      if (await store.queue({ eventId: e.id, guestId: g.id, kind, recipient: g.email, subject: subjectFor(kind, e), body: guestBody(kind as "reminder_1", e, g), createdAt: now })) queued++;
    }
  }
  return queued;
}

/** A send interrupted by a crash is checked against the Sent folder. It is only retried if it never left. */
async function recoverStuck(deps: Deps, report: TickReport): Promise<void> {
  const stuck = await deps.store.stuckSending(addMinutes(deps.clock.now(), -STUCK_AFTER_MINUTES));
  for (const m of stuck) {
    const id = messageIdFor(m, deps.mailboxUser);
    try {
      if (await deps.inbox.wasSent(id)) {
        const at = m.claimedAt!;
        await deps.store.markSent(m, id, at);
        if (m.kind === "invite" && m.eventId) await deps.store.startWindow(m.eventId, at);
      } else await deps.store.setMessage(m.id, { state: "queued", attempts: Math.max(0, m.attempts - 1), error: "interrupted before it left, retrying" });
    } catch (e) { report.problems.push(`sent folder check: ${msg(e)}`); return; }
  }
}

export async function drainQueue(deps: Deps, report: Pick<TickReport, "sent" | "problems">, budgetMs = TICK_BUDGET_MS): Promise<void> {
  const tickStart = deps.clock.now();
  while (deps.elapsed() < budgetMs) {
    const left = deps.dailySendLimit - (await usedLast24h(deps));
    if (left <= 0) { report.problems.push("daily send limit reached"); return; }
    const batch = await deps.store.claim(Math.min(BATCH, left), deps.clock.now(), tickStart);
    if (!batch.length) return;
    const results = await Promise.allSettled(batch.map((m) => deliver(deps, m)));
    report.sent += results.filter((r) => r.status === "fulfilled" && r.value === "done").length;
    const crashed = results.find((r) => r.status === "rejected");
    if (crashed) { report.problems.push(`delivery: ${msg((crashed as PromiseRejectedResult).reason)}`); return; }
    if (results.some((r) => r.status === "fulfilled" && r.value === "provider_down")) { report.problems.push("mail: provider unavailable, will retry on the next tick"); return; }
  }
}

async function finishClosing(deps: Deps): Promise<void> {
  for (const e of await deps.store.liveEvents()) {
    if (e.status === "closing" && !(await deps.store.hasOpenOutbound(e.id))) await deps.store.setEvent(e.id, { status: "closed" });
  }
}

/** What will happen to this guest next, for the dashboard. */
export function nextAction(e: EventRow, g: import("@/domain/types").GuestRow): { what: string; at: Date | null } {
  if (e.status === "closed" || e.status === "closing") return { what: "Nothing, the window is closed", at: null };
  if (g.optedOut) return { what: "Never emailed again (asked to be left alone)", at: null };
  if (g.unreachable) return { what: "No more emails (address bounced)", at: null };
  if (g.status === "DECLINED") return { what: "Never emailed again (declined)", at: null };
  if (!g.invitedAt) return { what: "Invite is about to go out", at: null };
  if (g.status === "ATTENDING") return { what: "Seat allocation at close", at: e.closeAt };
  if (g.status === "UNCLEAR") return g.clarificationSent ? { what: "Counted as not attending if still unclear", at: e.closeAt } : { what: "Clarification is about to go out", at: null };
  const due = g.lastEmailedAt ? addMinutes(g.lastEmailedAt, e.gapMinutes) : null;
  if (g.remindersSent < 2 && due && e.closeAt && due < e.closeAt) return { what: `Reminder ${g.remindersSent + 1}`, at: due };
  return { what: g.vip ? "Escalated to the host if silent" : "Counted as NO_REPLY if silent", at: e.closeAt };
}
