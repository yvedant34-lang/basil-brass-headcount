import { EMAILS_PER_GUEST_WORST_CASE } from "./constants";

/** Guests x 5, plus one Final headcount and one possible escalation per VIP. */
export const worstCaseEmails = (guests: number, vips: number) => guests * EMAILS_PER_GUEST_WORST_CASE + 1 + vips;

export interface BudgetInput { limit: number; sentLast24h: number; running: { guests: number; vips: number; alreadySent: number }[] }
export function emailsLeft(b: BudgetInput): number {
  const reserved = b.running.reduce((n, e) => n + Math.max(0, worstCaseEmails(e.guests, e.vips) - e.alreadySent), 0);
  return b.limit - b.sentLast24h - reserved;
}
