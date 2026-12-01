import { decide, applyReply } from "@/domain/reply";
import { guestBody, subjectFor } from "@/domain/emails";
import type { EventRow, GuestRow, MessageRow } from "@/domain/types";
import { ProviderUnavailable } from "@/llm/classify";
import { normEmail, tokenFrom } from "@/mail/address";
import { bounceClues, isAutoReply, isBounce } from "@/mail/detect";
import { stripReply } from "@/mail/strip";
import type { InboundEmail } from "@/mail/types";
import type { Deps } from "./deps";
import type { NewInbound, NewOutbound } from "./store";

async function matchGuest(deps: Deps, m: InboundEmail): Promise<GuestRow | null> {
  for (const r of m.recipients) {
    const token = tokenFrom(r, deps.mailboxUser);
    const g = token ? await deps.store.guestByToken(token) : null;
    if (g) return g;
  }
  const thread = await deps.store.outboundByMessageIds([m.inReplyTo, ...m.references].filter((x): x is string => !!x));
  if (thread?.guestId) return deps.store.getGuest(thread.guestId);
  const bySender = await deps.store.liveGuestsByEmail(m.from);
  return bySender.length === 1 ? bySender[0]! : null;
}

async function matchBounce(deps: Deps, m: InboundEmail): Promise<GuestRow[]> {
  const { addresses, messageIds } = bounceClues(m);
  const thread = await deps.store.outboundByMessageIds(messageIds);
  if (thread?.guestId) { const g = await deps.store.getGuest(thread.guestId); if (g) return [g]; }
  return (await Promise.all(addresses.map((a) => deps.store.liveGuestsByEmail(a)))).flat();
}

/** Save one email. Nothing is marked seen until this has returned. */
async function saveOne(deps: Deps, m: InboundEmail): Promise<void> {
  const { store } = deps;
  const base = { sender: m.from, recipient: m.recipients[0] ?? "", subject: m.subject.slice(0, 500), body: m.text.slice(0, 20_000), messageId: m.messageId, receivedAt: m.receivedAt };
  const save = (g: GuestRow | null, kind: NewInbound["kind"], state: NewInbound["state"], note: string | null) =>
    store.saveInbound({ ...base, eventId: g?.eventId ?? null, guestId: g?.id ?? null, kind, state, note });

  if (isBounce(m)) {
    const gs = await matchBounce(deps, m);
    await save(gs[0] ?? null, "bounce", "processed", "delivery failure notice");
    for (const g of gs) await store.markUnreachable(g.id, "delivery failure notice received", m.receivedAt);
    return;
  }
  const guest = await matchGuest(deps, m);
  if (!guest) { await save(null, isAutoReply(m) ? "auto_reply" : "unmatched", "processed", "no event or guest could be matched"); return; }
  if (isAutoReply(m)) { await save(guest, "auto_reply", "processed", "auto reply, not an RSVP. Reminders continue."); return; }
  const event = (await store.getEvent(guest.eventId))!;
  if (isLate(event, m.receivedAt)) { await save(guest, "late_reply", "processed", "arrived after the window closed"); return; }
  await save(guest, "reply", "pending", normEmail(m.from) === normEmail(guest.email) ? null : `sent from ${m.from}`);
}
const isLate = (e: EventRow, at: Date) => e.status !== "running" || (!!e.closeAt && at >= e.closeAt);

/** Returns true when the whole inbox was read. */
export async function readInbox(deps: Deps, budgetMs: number): Promise<boolean> {
  for (;;) {
    const batch = await deps.inbox.fetchUnseen(25, (ids) => deps.store.inboundKnown(ids));
    for (const m of batch) await saveOne(deps, m);
    if (batch.length) await deps.inbox.markSeen(batch.map((m) => m.uid));
    if (batch.length < 25) return true;
    if (deps.elapsed() > budgetMs) return false;
  }
}

/** Classify saved replies, oldest first. If the model is down the reply simply waits. */
export async function readReplies(deps: Deps, budgetMs: number): Promise<{ processed: number; waiting: number; error: string | null }> {
  const pending = await deps.store.pendingReplies();
  const blocked = new Set<string>();
  let processed = 0;
  let error: string | null = null;
  for (let i = 0; i < pending.length; i += 4) {
    if (deps.elapsed() > budgetMs || error) break;
    // One guest's replies stay in order: never two from the same guest at once.
    const batch: MessageRow[] = [];
    for (const m of pending.slice(i, i + 4)) if (!batch.some((b) => b.guestId === m.guestId) && !blocked.has(m.guestId!)) batch.push(m); else blocked.add(m.guestId!);
    const results = await Promise.allSettled(batch.map((m) => readOne(deps, m)));
    results.forEach((r, k) => {
      if (r.status === "fulfilled") { processed++; return; }
      blocked.add(batch[k]!.guestId!);
      if (r.reason instanceof ProviderUnavailable) error = r.reason.message; else throw r.reason;
    });
  }
  return { processed, waiting: pending.length - processed, error };
}

async function readOne(deps: Deps, m: MessageRow): Promise<void> {
  const { store, clock } = deps;
  const text = stripReply(m.body);
  const { result, raw } = text ? await deps.classify(text) : { result: null, raw: "" };
  const guest = (await store.getGuest(m.guestId!))!;
  const event = (await store.getEvent(guest.eventId))!;
  const decision = decide(result, text);
  const now = clock.now();
  const classification = { messageId: m.id, eventId: event.id, guestId: guest.id, strippedText: text, raw: raw.slice(0, 8000), result, confidence: result?.confidence ?? null, rule: decision.rule, at: now };

  if (event.status !== "running") {
    await store.saveReply({ guestId: guest.id, patch: {}, inboundId: m.id, classification, audit: { change: "no change", reason: "read after the event closed" }, outbound: null, at: now });
    return;
  }
  const effect = applyReply(guest, decision, text, m.createdAt);
  let outbound: NewOutbound | null = null;
  if (effect.clarify && !(event.closeAt && now >= event.closeAt)) {
    outbound = { eventId: event.id, guestId: guest.id, kind: "clarification", recipient: guest.email, subject: subjectFor("clarification", event), body: guestBody("clarification", event, guest), createdAt: now };
  }
  await store.saveReply({ guestId: guest.id, patch: effect.patch, inboundId: m.id, classification, audit: { change: effect.change, reason: effect.reason }, outbound, at: now });
}
