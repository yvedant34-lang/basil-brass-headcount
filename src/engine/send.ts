import { addMinutes } from "@/domain/clock";
import { MAX_SEND_ATTEMPTS } from "@/domain/constants";
import { canSend, type PolicyGuest } from "@/domain/policy";
import { GUEST_KINDS, type EventRow, type GuestEmailKind, type GuestRow, type MessageRow } from "@/domain/types";
import { isOwnInbox, normEmail, replyAddress } from "@/mail/address";
import { MailProviderDown, MailRejected, MailUncertain } from "@/mail/types";
import type { Deps } from "./deps";

export class RecipientRefused extends Error {}

const isGuestKind = (k: MessageRow["kind"]): k is GuestEmailKind => (GUEST_KINDS as readonly string[]).includes(k);

/** The allowlist. Guest emails go to that guest's roster address; host emails go to that event's host. Nothing else exists. */
export function assertAllowedRecipient(m: Pick<MessageRow, "kind" | "recipient" | "guestId">, event: EventRow, guest: GuestRow | null): void {
  const to = normEmail(m.recipient);
  if (isGuestKind(m.kind)) {
    if (!guest || guest.id !== m.guestId || guest.eventId !== event.id || normEmail(guest.email) !== to) throw new RecipientRefused("recipient is not this guest's roster address");
    return;
  }
  if (!["final_headcount", "escalation", "rejection"].includes(m.kind)) throw new RecipientRefused("unknown email kind");
  if (normEmail(event.hostEmail) !== to) throw new RecipientRefused("recipient is not this event's host");
}

/** Our own Message-ID, derived from the row, so a crashed send can be looked up later. */
export const messageIdFor = (m: Pick<MessageRow, "id">, user: string) => `<bb-${m.id}@${user.split("@")[1]}>`;

/** THE ONLY function in the system that sends an email. */
export async function sendEmail(deps: Deps, m: MessageRow, event: EventRow, guest: GuestRow | null): Promise<string> {
  assertAllowedRecipient(m, event, guest);
  if (isOwnInbox(m.recipient, deps.mailboxUser)) throw new RecipientRefused("recipient is the system's own inbox");
  if (!/^\[[^\]]+\] /.test(m.subject)) throw new RecipientRefused("subject does not start with the event ID");
  const { messageId } = await deps.mailer.send({
    to: m.recipient, subject: m.subject, text: m.body, messageId: messageIdFor(m, deps.mailboxUser),
    replyTo: guest && isGuestKind(m.kind) ? replyAddress(deps.mailboxUser, guest.token) : undefined,
  });
  return messageId;
}

/** What has been used of the provider's daily allowance. */
export async function usedLast24h(deps: Pick<Deps, "store" | "clock" | "receivedCounts">): Promise<number> {
  const since = addMinutes(deps.clock.now(), -24 * 60);
  return (await deps.store.sentSince(since)) + (deps.receivedCounts ? await deps.store.receivedSince(since) : 0);
}

export function policyView(g: GuestRow, event: EventRow, all: readonly GuestRow[], unread: ReadonlySet<string>): PolicyGuest {
  return {
    ...g, closeAt: event.closeAt, gapMinutes: event.gapMinutes, hasUnreadReply: unread.has(g.id),
    addressSuppressed: all.some((o) => normEmail(o.email) === normEmail(g.email) && (o.optedOut || o.unreachable)),
  };
}

/** Deliver one claimed message. Returns "provider_down" so the batch can stop. */
export async function deliver(deps: Deps, m: MessageRow): Promise<"done" | "provider_down"> {
  const { store, clock } = deps;
  const event = m.eventId ? await store.getEvent(m.eventId) : null;
  if (!event) { await store.setMessage(m.id, { state: "cancelled", error: "no event" }); return "done"; }
  const all = m.guestId ? await store.guests(event.id) : [];
  const guest = all.find((g) => g.id === m.guestId) ?? null;

  if (isGuestKind(m.kind)) {
    const unread = new Set((await store.pendingReplies()).map((p) => p.guestId).filter((x): x is string => !!x));
    const verdict = guest ? canSend(policyView(guest, event, all, unread), m.kind, clock.now()) : { ok: false as const, reason: "guest not found" };
    if (!verdict.ok) {
      await store.setMessage(m.id, { state: "cancelled", error: verdict.reason });
      await store.audit({ eventId: event.id, guestId: m.guestId, change: `${m.kind} not sent`, reason: verdict.reason, at: clock.now() });
      return "done";
    }
  }
  let id: string;
  try {
    id = await sendEmail(deps, m, event, guest);
  } catch (e) {
    return handleFailure(deps, m, guest, e);
  }
  // Outside the try on purpose: the email has left. If saving fails the row stays "sending" and the Sent folder settles it.
  const at = clock.now();
  await store.markSent(m, id, at);
  if (m.kind === "invite") await store.startWindow(event.id, at);
  return "done";
}

async function handleFailure(deps: Deps, m: MessageRow, guest: GuestRow | null, e: unknown): Promise<"done" | "provider_down"> {
  const { store, clock } = deps;
  const why = e instanceof Error ? e.message.slice(0, 300) : "unknown error";
  if (e instanceof MailProviderDown) {
    // The provider, not the message, is at fault: it does not use up one of the message's attempts.
    await store.setMessage(m.id, { state: "queued", attempts: Math.max(0, m.attempts - 1), error: why });
    return "provider_down";
  }
  // Left as "sending": the next ticks look in the Sent folder before deciding.
  if (e instanceof MailUncertain) { await store.setMessage(m.id, { state: "sending", error: why }); return "provider_down"; }
  const final = e instanceof RecipientRefused || e instanceof MailRejected || m.attempts >= MAX_SEND_ATTEMPTS;
  await store.setMessage(m.id, { state: final ? "failed" : "queued", error: why });
  if (e instanceof RecipientRefused) await store.audit({ eventId: m.eventId, guestId: m.guestId, change: `${m.kind} refused`, reason: why, at: clock.now() });
  if (e instanceof MailRejected && guest && isGuestKind(m.kind)) await store.markUnreachable(guest.id, `the mail server refused the address: ${why}`, clock.now());
  return "done";
}
