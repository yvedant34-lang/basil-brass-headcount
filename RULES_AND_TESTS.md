# Rules and tests

Each hard rule lives in one place and has a test named after it. Engine tests run twice: on the in-memory store and on real Postgres (PGlite).

| # | Rule | Where it lives | Tests |
|---|---|---|---|
| 1 | Never contacts the caterer | `engine/send.ts` `assertAllowedRecipient` | `engine.test.ts` "rule 1" (caterer, address in a reply, address in model output, tampered row, single sender) |
| 2 | Every guest emailed once and asked | `engine/upload.ts`, `domain/emails.ts` | "rule 2" |
| 3 | Reminder after the gap, two at most | `domain/policy.ts` | "rule 3" ×3, `policy.test.ts` |
| 4 | Declined or opted out: never again | `domain/policy.ts` | "rule 4" ×3, `policy.test.ts` |
| 5 | One clarification, then not attending | `domain/reply.ts`, `domain/policy.ts` | "rule 5" ×2 |
| 6 | Plus ones take seats, capacity holds | `domain/allocate.ts` | `domain.test.ts` "rule 6" (full, one over, bigger than the venue, 3,000 random rosters) |
| 7 | VIPs first, then reply order, waitlist told | `domain/allocate.ts`, `engine/close.ts` | "rule 7" |
| 8 | Silent VIP escalated, not counted | `engine/close.ts` | "rule 8" |
| 9 | Exactly one Final headcount, exact format | `domain/headcount.ts`, unique index | "rule 9" ×2 |
| 10 | Subject starts with the event ID | `domain/emails.ts`, checked again in `sendEmail` | "rule 10" |
| 11 | Bad file: host told, guests not emailed | `roster/parse.ts`, `engine/upload.ts` | `roster.test.ts` (one per reason), `upload.test.ts` |
| 12 | Email only | one mailer, no other channel | "rule 12" |

Also tested: model outage, inbox outage, provider outage, mid-send crash, bounces, auto replies, late replies, reply matching, duplicate emails, rate limits, leases, CSV formula defusing, quote stripping, SMTP error sorting, the send budget and the reconciliation lock.

The Excel file: `excel-to-email.test.ts` uploads real workbooks and checks every send minute against `reminder_gap_minutes` and `rsvp_window_minutes`, and that capacity, VIPs, host, IDs, order and addresses come from the cells. Resend: `resend.test.ts`.

## Choices the brief leaves open

| Choice | Set in |
|---|---|
| Unclear after clarification is reported as DECLINED | `UNRESOLVED_STATUS` |
| A party that does not fit is waitlisted whole, and the next is still tried | `allocateSeats` |
| Reply order is when attendance became clear; changing party size keeps the place | `applyReply` |
| Dietary lines use one label per seated person, so they add up to the total | `dietaryLabel` |
| Allergies: dashboard and kitchen sheet only (owner's decision, 1 Dec 2026) | `headcount.ts` |
| An unclear reply after a decline changes nothing and sends nothing | `applyReply` |
| A VIP who said maybe and never clarified is not escalated, because they did reply | `computeClose` |
| A missing event name is rejected, because invites cannot be written without it | `parse.ts` |
| A closed event's ID can be reused only after the host archives it | `upload.ts` |
