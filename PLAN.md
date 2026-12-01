# Plan: Basil & Brass Headcount Desk

Status: **approved 1 Dec 2026**, with the two decisions marked below.

## 0. What the template actually contains

Read from `template/BasilBrass_Input_Template.xlsx`, not guessed.

| Sheet | Headers (exact) |
|---|---|
| `Guests` | `guest_id`, `name`, `email`, `vip` |
| `Event` | `event_id`, `event_name`, `venue_capacity`, `host_email`, `reminder_gap_minutes`, `rsvp_window_minutes` |

The template holds **one** sample row per sheet, not three, so these are all the sample rows there are:

- Guests row 2: `G001` / `Neha Joshi` / `neha.joshi@example.com` / `Yes`
- Event row 2: `EV-01` / `Annual Client Dinner` / `60` / `host@example.com` / `15` / `45`

The cells are stored as inline strings, so the parser is tested against this file itself.

**Changed 1 Dec 2026 by the owner:** the passcode and the reply lab are removed. Resend replaces Gmail for sending and receiving. Gmail stays as an option. The schedule is every 30 seconds.

## 1. Components map

| Box | What it is |
|---|---|
| **Trigger** | Host uploads a roster. After that, one Supabase `pg_cron` call a minute to `POST /api/tick` (decided 1 Dec 2026; GitHub Actions is the 5 minute backup). |
| **Input** | One `.xlsx` roster. Guest reply emails. |
| **Context** | Event rules from the file, guest history, the brief's rules (in code). |
| **Processing** | Roster validation, state machine, policy gate, reminder timing, seat allocation. All plain code. |
| **AI** | One job: turn a guest's own words into a checked `ReplyResult`. It cannot pick a recipient or send mail. |
| **Output** | Guest emails; host rejection, escalation and Final headcount emails; dashboard. |
| **Human decision: host reviews and forwards to caterer** | The host reads the Final headcount, rules on silent VIPs, and contacts the caterer personally. No field, setting or code path can email a caterer. |

## 2. Architecture

`runTick(deps)` is the whole system. It takes a `Store`, a `Mailer`, an `Inbox`, a `Classifier` and a `Clock`.
Production passes Postgres, Gmail SMTP, Gmail IMAP, the LLM and the real clock. The simulator passes
in-memory versions and a virtual clock. The rules live in pure functions that both use.

Tick order: lease → read inbox → classify replies → close due events → queue due emails → send a bounded batch (20 s budget).

## 3. Data model (Postgres, own schema `basil`, not exposed through the Supabase REST API)

| Table | Key columns | Constraints |
|---|---|---|
| `events` | event_code, name, capacity, host_email, gap, window, t0, close_at, status, file_hash, archived_at | one live event per event_code |
| `guests` | guest_code, position, name, email, vip, token, status, party_size, seats, dietary, opted_out, unreachable, reminders_sent, clarification_sent, attending_since | unique (event, guest_code), unique token |
| `messages` | direction, kind, recipient, subject, body, message_id, state, attempts, timestamps | unique (event, guest, kind) outbound; unique (event, kind) for final headcount; unique inbound message_id |
| `classifications` | stripped text, model output, parsed result, confidence, deciding rule | one per inbound message |
| `audit_log` | event, guest, change, reason, at | append only |
| `send_log` | message, sent_at | rolling 24 h send budget |
| `locks`, `rate_limits` | tick lease, upload attempts | |

ORM: **Drizzle**. Its migrations are plain SQL that can be reviewed in the repo, it has no separate engine
binary to ship to Vercel, and it exposes row locks and partial unique indexes, which the double-send rules need.

## 4. Guest state machine

| From | Input | To | Side effect |
|---|---|---|---|
| INVITED / REMINDED | clear yes | ATTENDING | stop reminders |
| any but OPTED_OUT | clear no | DECLINED | never emailed again |
| any | opt-out phrase or model opt_out | OPTED_OUT (reported as DECLINED) | never emailed again |
| INVITED / ATTENDING | unclear, none sent yet | UNCLEAR | one clarification, stop reminders |
| UNCLEAR | unclear again | UNCLEAR | nothing sent; closes as `UNRESOLVED_STATUS` |
| DECLINED | unclear | DECLINED | nothing sent |
| ATTENDING | food details or a "thanks" | ATTENDING | merge food details |
| any | auto reply | unchanged | logged, reminders continue |
| any | bounce | unchanged, unreachable | stop emailing that address |
| any | arrives after close | unchanged | logged and ignored |

At close: ATTENDING → seated (`ATTENDING`) or `WAITLISTED`; UNCLEAR → `DECLINED`; no reply → `NO_REPLY` (VIP → escalation).

## 5. Every email the system can send

To guests: invite, reminder 1, reminder 2, clarification, waitlist notice.
To the host: rejection, escalation (one per silent VIP), Final headcount (exactly one). Nothing else exists.

## 6. Your added requirements: food and allergies

- The invite and clarification offer **veg, non veg, both, or Jain**, for the guest and everyone they bring, and ask about allergies.
- Each seated person gets **exactly one label** in the `DIETARY` lines, so the lines always add up to the total: vegetarian, non vegetarian, both, jain (also vegan or eggetarian if they say so), with a non-allergy restriction joined on when given (for example `vegetarian + gluten free`), else "no requirement given".
- **Decided by the owner of this build (1 Dec 2026): allergies appear on the dashboard and in the kitchen sheet CSV only, never in the Final headcount email**, which keeps its exact format.
- The guest's exact words are stored beside each label. If a reply mentions an allergy and the model returned none, the dashboard flags it for the host.

## 7. Where your inputs conflict, and what I will do

1. **Public repo** (your message) over private (the prompt).
2. **120-guest events do not fit personal Gmail.** The prompt's worst case is guests × 5, so 120 guests needs 600+ against a limit of 500. The preflight refuses anything above about 99 guests until `DAILY_SEND_LIMIT` is raised on Google Workspace (2,000).
3. **Access:** open while on the test sender, private links and closed uploads with a real domain (see SECURITY.md).
4. **Re-uploading an event ID** that is running is refused. A closed event must be archived by the host first, so nobody is invited twice by accident.
5. **A follow-up like "also, I'm allergic to peanuts"** adds to the yes rather than counting as unclear.
6. **Shared address:** if one person at an address opts out, that address is not emailed again in that event.
7. **Replies that arrived before the close but could not be read yet** (LLM or inbox down) hold the close for up to 15 minutes, so an outage does not turn a yes into a NO_REPLY.
8. **Fonts:** TT Ramillas is commercial, so headings use Cormorant Garamond 300 and body uses Manrope 500, both named as substitutes in DESIGN.md. Walnut `#978e81` fails contrast on parchment, so anything you must read uses Espresso or Onyx.
9. **Gmail and Gemini keys:** I never type them. `npm run setup` prompts you with hidden input and writes to `.env.local` and Vercel.

## 8. Features I will build beyond the brief (all host-side of The Cut)

- **Reconciliation lock:** before the Final headcount is queued, code proves seats ≤ capacity, line total = TOTAL, dietary sum = TOTAL, and one line per guest. If any fails, nothing is sent and the dashboard says why.
- **"If it closed now" projection** and a capacity bar, using the same allocator as the real close.
- **Allergy watch** panel with the guest's exact words.
- **Kitchen sheet CSV:** one row per seated person with meal and allergies, for the host to forward.
- **Crash-safe sending:** a send interrupted midway is checked against Gmail's Sent folder before any retry.
- **Evidence timeline:** the words that decided each status.

Suggested for later (in ROADMAP.md): cross-event opt-out list, no-show learning per client, host-approved waitlist promotion, cost-avoided report, Marathi and Hindi invites.

## 9. Tests

- One named test per hard rule (12), plus `canSend` full coverage, allocation edges, parser rejections, reply stripping, auto-reply and bounce detection.
- Integration tests on real Postgres (PGlite) through the same `Store`.
- Golden set of 40+ replies, `npm run eval` against the real LLM.
- Playwright: upload, validation errors, dashboard.
- `npm run smoke -- --url`, then one live run recorded in `LIVE_RUN.md`.
- Secrets: `gitleaks` over the full history before the repo is made public.
