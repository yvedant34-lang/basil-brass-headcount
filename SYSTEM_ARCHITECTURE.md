# System architecture

## Components map

```mermaid
flowchart LR
  subgraph T[Trigger]
    U[Host uploads roster]
    C[Supabase pg_cron, every 30 seconds]
    B[GitHub Actions, every 5 minutes, backup]
  end
  subgraph I[Input]
    X[One .xlsx roster]
    R[Guest reply emails]
  end
  subgraph K[Context]
    E[Event rules from the file]
    H[Guest history]
  end
  subgraph P[Processing, plain code]
    V[Roster validation]
    S[Guest state machine]
    G[Policy gate: canSend]
    A[Seat allocation]
    L[Reconciliation lock]
  end
  subgraph M[AI, one job]
    N[Read one reply into a checked ReplyResult]
  end
  subgraph O[Output]
    GE[Guest emails]
    HE[Host emails: rejection, escalation, Final headcount]
    D[Dashboard and CSVs]
  end
  HD{{Host reviews and forwards to caterer}}
  U --> X --> V --> E --> S
  C --> S
  B --> S
  R --> N --> S
  H --> S
  S --> G --> GE
  S --> A --> L --> HE
  S --> D
  HE --> HD
  D --> HD
```

The hexagon is a person. There is no box, field, setting or code path that can email a caterer.

## One minute in the life of the system

`runTick(deps)` in `src/engine/tick.ts` is the whole engine. Production gives it Postgres, Resend (or Gmail), the model and the real clock. The simulator gives it memory and a virtual clock. The rules are the same functions.

```mermaid
sequenceDiagram
  participant S as Scheduler
  participant T as POST /api/tick
  participant DB as Postgres
  participant IM as Resend receiving
  participant AI as Model
  participant SM as Resend sending
  S->>T: Bearer CRON_SECRET
  T->>DB: take the lease (one tick at a time)
  T->>IM: list received mail, fetch what is not saved
  T->>DB: save each email
  T->>SM: ask for bounces and complaints
  T->>AI: read each saved reply
  Note over T,AI: Model down: the reply waits. It is never called unclear.
  T->>DB: status, classification, audit and clarification in one transaction
  T->>DB: close due events (row lock, once)
  T->>DB: queue due reminders (unique per guest and kind)
  T->>DB: claim a batch (skip locked)
  T->>SM: sendEmail, the only sender
  T->>DB: mark sent, count, set T0 on the first invite
```

Replies are read before reminders are queued, so a guest who just answered is not reminded. A tick stops itself after about 20 seconds and the next one carries on.

## Guest states

```mermaid
stateDiagram-v2
  [*] --> INVITED
  INVITED --> ATTENDING: clear yes
  INVITED --> DECLINED: clear no
  INVITED --> UNCLEAR: unclear, one clarification
  UNCLEAR --> ATTENDING: clear yes
  UNCLEAR --> DECLINED: clear no
  ATTENDING --> DECLINED: clear no
  ATTENDING --> UNCLEAR: hedges, one clarification
  DECLINED --> ATTENDING: clear yes
  INVITED --> OPTED_OUT
  UNCLEAR --> OPTED_OUT
  ATTENDING --> OPTED_OUT
  DECLINED --> OPTED_OUT
  OPTED_OUT --> [*]: permanent
```

At the close: ATTENDING becomes `ATTENDING` or `WAITLISTED`, UNCLEAR becomes `UNRESOLVED_STATUS` (`DECLINED`), DECLINED and OPTED_OUT become `DECLINED`, INVITED becomes `NO_REPLY` and, for a VIP, an escalation.

## The clock and the Excel file

| Cell | What it decides |
|---|---|
| `rsvp_window_minutes` | close = first invite sent + this, exactly |
| `reminder_gap_minutes` | reminder when this long has passed since that guest's last email, if the window is still open, twice at most |
| `venue_capacity` | seats that can be allocated |
| `vip` | seating priority and escalation |
| `host_email` | the only host address that can be written to |
| `event_id`, `event_name` | the subject tag and the wording |
| `guest_id`, row order | the lines of the Final headcount |

The live schedule runs every 30 seconds, so an email leaves at most about half a minute after its minute, plus sending time. `closeAt` is stored, so a late tick never extends the window: a reply received after it is late whenever it is read. An outage can delay the close by up to 15 minutes to save replies that arrived in time.

## Data model

Postgres, schema `basil`, not exposed through Supabase's REST API. The app's login can read and write rows and cannot change the schema.

```mermaid
erDiagram
  events ||--o{ guests : has
  events ||--o{ messages : has
  guests ||--o{ messages : "sent to or from"
  messages ||--o| classifications : "read as"
  guests ||--o{ audit_log : explains
  events ||--o{ send_budget : "counts sends"
  events { uuid id text code int capacity text host_email timestamptz t0 timestamptz close_at text status text file_hash text hold_reason }
  guests { uuid id text code bool vip text token text status jsonb people bool opted_out bool unreachable int reminders_sent timestamptz attending_since text final_status int seats }
  messages { uuid id text direction text kind text recipient text state int attempts text message_id }
  classifications { text stripped_text text raw jsonb result real confidence text rule }
```

`people` holds one entry per seat: meal, other restrictions, allergies and the guest's words.

| Guarantee | How the database enforces it |
|---|---|
| No email twice | unique (event, guest, kind) outbound |
| One Final headcount | unique (event, kind) for host emails |
| One live event per ID | partial unique index on lower(code) |
| A reply counted once | unique inbound Message-ID |
| One closer | `select … for update` on a running event |
| One sender per email | `for update skip locked` claim |

## Reply reading

1. `stripReply` removes quotes, signatures and the original invite.
2. The model returns JSON. `ReplyResultSchema` is strict: an extra field, such as a recipient, fails it. One retry, then unclear.
3. `decide` applies the code rules: opt-out phrase first, confidence below 0.7, unclear plus ones, parties over 20.
4. `applyReply` moves the state machine.

The brief's `ReplyResult` gained three things for this build: `reply_type` (so "thanks" or "I'm also allergic to prawns" does not undo a yes), and `meal`, `restrictions` and `allergies` per person in place of one free-text requirement.

| Layer against injected instructions | |
|---|---|
| Prompt | the reply is fenced and declared to be data |
| Schema | nothing in it can name a recipient or an action |
| Code | recipients come only from the roster and event row |
| Allowlist | `assertAllowedRecipient` runs inside the only send function |
| Labels | food labels are reduced to plain words, so a reply cannot forge a line of the Final headcount |

## When things fail

| Failure | What happens |
|---|---|
| Model down or rate limited | Replies wait. No clarification, no reminder. The close waits up to 15 minutes for replies that arrived in time. |
| Inbox down | The close waits up to 15 minutes, since a yes may be sitting there. |
| Mail provider down | Nothing is lost and no attempt is used up. T0 has not started if no invite left. |
| Connection drops mid-send | The row stays "sending". After 3 minutes it is sent again with the same idempotency key, so Resend cannot deliver it twice. (Gmail: the Sent folder is searched for our Message-ID first.) |
| Crash after sending, before saving | Same check, so no duplicate. |
| One message keeps failing | Retried on later ticks, three times, then shown as failed with a retry button. |
| Address refused, bounced, suppressed or marked as spam | Guest marked unreachable. Silent VIPs are still escalated. |
| Two ticks at once | One holds the lease. Constraints and locks hold even without it. |
| The sums do not reconcile | The Final headcount is held, and the dashboard says why. |
| Event too big for the send limit | Refused on screen before anything is sent. |

## Scheduling

Vercel Hobby cron runs at most daily, so it is not used. Supabase `pg_cron` calls `basil.call_tick()` every 30 seconds, which, while an event is live, posts to `/api/tick` with a secret read from Supabase Vault. GitHub Actions is the backup. Ticks are idempotent.

## Stack

| Part | Choice | Why |
|---|---|---|
| App | Next.js 16 App Router, TypeScript, Vercel (Mumbai) | One deployable, near the database |
| Database | Supabase Postgres, Drizzle | Plain SQL migrations, row locks, partial indexes |
| Mail | Resend REST API behind `Mailer` and `Inbox`; Gmail (Nodemailer, ImapFlow) as an alternative | One key sends and receives; idempotency keys; delivery reports |
| Roster | ExcelJS | Reads every cell type Excel produces |
| Model | Gemini or Anthropic behind `Classifier` | Chosen by environment variable |
| Tests | Vitest, PGlite, Playwright | Same rules on memory and real Postgres |

ExcelJS 4.4.0 is the current release and is widely used, but its last release was in 2023. Its one flagged dependency (`uuid`) is overridden to a fixed version.
