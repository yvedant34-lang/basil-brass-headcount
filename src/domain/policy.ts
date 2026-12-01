import { MAX_REMINDERS } from "./constants";
import { addMinutes } from "./clock";
import type { GuestEmailKind, GuestRow } from "./types";

/** Everything the policy gate needs to know about a guest, and nothing more. */
export interface PolicyGuest extends Pick<GuestRow,
  "status" | "optedOut" | "unreachable" | "remindersSent" | "clarificationSent" | "invitedAt" | "lastEmailedAt" | "finalStatus"> {
  closeAt: Date | null;
  gapMinutes: number;
  /** Someone sharing this address opted out, or the address bounced. */
  addressSuppressed: boolean;
  /** A reply from this guest is saved but has not been read yet. */
  hasUnreadReply: boolean;
}

export type Verdict = { ok: true } | { ok: false; reason: string };
const no = (reason: string): Verdict => ({ ok: false, reason });
const YES: Verdict = { ok: true };

/** The policy gate. Every guest email in the system is decided here and nowhere else. */
export function canSend(guest: PolicyGuest, kind: GuestEmailKind, now: Date): Verdict {
  if (guest.optedOut || guest.status === "OPTED_OUT") return no("guest asked to be left alone");
  if (guest.addressSuppressed) return no("this address is suppressed");
  if (guest.unreachable) return no("address bounced");
  if (guest.status === "DECLINED") return no("guest declined");

  if (kind === "waitlist") {
    return guest.finalStatus === "WAITLISTED" ? YES : no("guest is not on the waitlist");
  }
  if (guest.closeAt && now >= guest.closeAt) return no("window is closed");

  switch (kind) {
    case "invite":
      return guest.invitedAt ? no("already invited") : YES;
    case "reminder_1":
    case "reminder_2": {
      const alreadySent = kind === "reminder_1" ? 0 : 1;
      if (guest.status !== "INVITED") return no("guest has replied");
      if (guest.hasUnreadReply) return no("a reply is waiting to be read");
      if (!guest.invitedAt || !guest.lastEmailedAt) return no("not invited yet");
      if (guest.remindersSent >= MAX_REMINDERS) return no("two reminders already sent");
      if (guest.remindersSent !== alreadySent) return no("reminder out of sequence");
      if (now < addMinutes(guest.lastEmailedAt, guest.gapMinutes)) return no("reminder gap has not passed");
      return YES;
    }
    case "clarification":
      if (guest.status !== "UNCLEAR") return no("reply is not unclear");
      return guest.clarificationSent ? no("clarification already sent") : YES;
  }
}
