# Product roadmap

**Problem.** About 15 events a month, 40 to 120 guests each. The final headcount is wrong for about one in three, and each miss costs ₹40,000 to ₹60,000 in over-ordered food.

**Measure of success.** Share of events where seated people differ from the Final headcount, and executive minutes spent chasing guests (target: zero).

## Now: built

| Feature | Why it matters |
|---|---|
| Roster validation with row-level errors | Bad lists stop before any guest is emailed |
| Invite, two reminders, one clarification, waitlist notice | The chasing is gone |
| Meal choice and allergies per seat | The kitchen cooks for people, not for an average |
| VIP-first, reply-order, whole-party seating | Capacity is a hard limit |
| One Final headcount, one escalation per silent VIP | One number to trust, one list of calls to make |
| **Reconciliation lock** | A headcount that does not add up is never sent |
| **"If it closed now" projection and capacity bar** | The host sees an overflow coming, using the same allocator as the close |
| **Allergy watch** with exact words, and a flag when the model may have missed one | The costliest mistake gets a human look |
| **Kitchen sheet CSV** | One row per seated person, for the host to forward |
| **Crash-safe sending** with idempotency keys | No duplicates, no silent losses |
| **Evidence timeline** per guest | "Why is G014 declined?" has an answer on screen |
| **Simulator** | A two-hour event rehearsed in a second |
| Send budget preflight, health check, golden-set accuracy | Failures are seen before they cost money |

## Next: 0 to 6 weeks

| Idea | Value | Effort | Guardrail |
|---|---|---|---|
| **Host decisions on silent VIPs.** The host marks a VIP in or out after the close, and the dashboard recalculates | High | S | No email to guests; the sent headcount is never rewritten |
| **Host-approved waitlist promotion** when a guest drops out late | High | M | The host clicks; the system never promises a seat |
| **Guest opt-out list across events** | High | S | Honours "leave me alone" beyond one event; needs a rule for shared test inboxes |
| **Verified agency domain on a paid Resend plan** | High | S | Needed before any event above about 14 guests |
| **Event date, time and venue** columns in the template | Medium | S | Fewer "what time?" replies that read as unclear |
| **Invites in Hindi and Marathi** next to English | Medium | S | Same questions, same rules |

## Later: 6 weeks and beyond

| Idea | Value | Effort |
|---|---|---|
| **No-show learning.** The host records who actually came; the desk shows each client's usual show-up rate beside the count, as information only | High | M |
| **Cost-avoided report.** Food ordered against people served, per month, from figures the agency enters | High | M |
| **Dish coverage check.** The host enters the menu; the desk flags seated guests with nothing safe to eat | High | M |
| **Seating hints.** Keep parties together and VIPs near the host | Medium | M |
| **Accuracy watch.** Weekly golden-set run in CI, alert when reading drops | Medium | S |
| **Calendar file** for seated guests, as a sixth guest email the brief would have to allow | Medium | S |
| **Company sign-in** (Google or Microsoft) before real guests, replacing open access | High | M |
| Roles for executives, hosts and the owner | Medium | M |
| Personal data clean-up 30 days after an event | Medium | S |

## Not doing

| Idea | Why not |
|---|---|
| Emailing or integrating the caterer | Cut by the brief. The host decides. |
| WhatsApp or SMS | Guests are reachable by email only |
| Guest accounts or a form | Guests answer in their own words |
| Progress emails to the host | The brief lists every email that may exist |
| Predicting no-shows into the headcount | A guess inside a number people trust |

## Risks to watch

Resend plan limits and spam filters; model misreads; free-tier data use; Vercel Hobby's non-commercial terms; roster quality.
