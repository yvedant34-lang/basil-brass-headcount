import { EMAILS_PER_GUEST_WORST_CASE, REPLIES_PER_GUEST_RESERVED } from "./constants";

/** Guests x 5, plus one Final headcount and one possible escalation per VIP. Where received mail counts too, plus the replies. */
export const worstCaseEmails = (guests: number, vips: number, receivedCounts = false) => guests * (EMAILS_PER_GUEST_WORST_CASE + (receivedCounts ? REPLIES_PER_GUEST_RESERVED : 0)) + 1 + vips;

export interface BudgetInput { limit: number; usedLast24h: number; receivedCounts?: boolean; running: { guests: number; vips: number; alreadySent: number }[] }
export function emailsLeft(b: BudgetInput): number {
  const reserved = b.running.reduce((n, e) => n + Math.max(0, worstCaseEmails(e.guests, e.vips, b.receivedCounts) - e.alreadySent), 0);
  return b.limit - b.usedLast24h - reserved;
}
