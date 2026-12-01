# Basil & Brass Headcount Desk

The event host uploads one Excel guest list. The desk emails every guest, reads their replies in their own words, reminds the silent ones, seats parties within the venue's capacity, and sends the host **one Final headcount email** with a dietary summary when the RSVP window closes. Nobody on the team chases a guest.

It never contacts the caterer. The host reads the count and decides what to forward.

| Read this | For |
|---|---|
| [SYSTEM_ARCHITECTURE.md](SYSTEM_ARCHITECTURE.md) | How it works, the diagrams, the data model, and what happens when things fail |
| [PLAN.md](PLAN.md) | The approved plan, and where the inputs conflicted |
| [PRODUCT_ROADMAP.md](PRODUCT_ROADMAP.md) | What is built, what is next, what will not be built |
| [RULES_AND_TESTS.md](RULES_AND_TESTS.md) | Each hard rule, where it lives, and the test that proves it |
| [SECURITY.md](SECURITY.md) | Keys, personal data and what is protected how |
| [DESIGN.md](DESIGN.md) | The style reference the interface follows |
| [LIVE_RUN.md](LIVE_RUN.md) | Real emails from a live event |

## What it does

- **Validates the roster** and tells the host exactly what is wrong, by sheet and row, on screen and by email. A bad file sends nothing to guests.
- **Asks every guest** if they are coming, who they bring, what each person eats (veg, non veg, both or Jain) and about allergies.
- **Reads replies** in English, Hindi, Marathi or a mix. A maybe gets exactly one clarification. Two reminders at most. A decline or opt out ends all email.
- **Seats whole parties**: VIPs first, then reply order, never over capacity, never split.
- **Reports once**, in the exact format, with the dietary lines adding up to the total. Each silent VIP is escalated separately.
- **Records allergies per seat**, with the guest's exact words, on the dashboard and in the kitchen sheet CSV for the host to forward.

## Try it without any keys

```bash
npm ci
npm run simulate        # three full events in memory, every email in order
npm run dev:demo        # the whole app on an in-memory store
npm test                # rules, on an in-memory store and on real Postgres (PGlite)
npm run test:e2e        # browser tests
```

## Switch it on

1. A [Resend](https://resend.com) account: a **Full access** API key, a verified sending domain, and the receiving domain (`….resend.app`) from Emails, Receiving. Gmail works too with `MAIL_PROVIDER=gmail`.
2. A Postgres database. Apply `drizzle/0000_init.sql`, then `supabase/01_app_role.sql` and `supabase/02_scheduler.sql`. `scripts/db-credential.ts` makes the login.
3. A model API key (Gemini or Anthropic).
4. Link the project (`vercel link`), then:

```bash
npm run setup           # hidden input; checks every key before storing it
```

```bash
vercel deploy --prod
```

```bash
npm run smoke -- --url https://your-app.vercel.app
```

`npm run setup` writes to `.env.local`, Vercel, GitHub Actions and Supabase Vault. Keys are never printed and never committed. [.env.example](.env.example) lists every variable.

## Checks

| Command | What it proves |
|---|---|
| `npm test` | Every hard rule, validation reason, policy branch and failure mode |
| `tests/excel-to-email.test.ts` | Real workbooks, uploaded: every reminder and close lands on the minute the file gives |
| `npm run db:check` | On the live database: of three racing callers, exactly one uploads, sends, closes, ticks |
| `npm run eval` | Reply reading accuracy on the golden set (47 of 48 on Gemini, 1 Dec 2026), against the real model, with every miss listed |
| `npm run smoke -- --url` | A deployment is healthy and gives the exact expected result |
| `GET /api/health` | Database, sending, receiving, model key and scheduler, and which one failed |

## Access

There is no passcode, by the owner's decision.

| Sender | Events list | Event pages | Uploads |
|---|---|---|---|
| Resend test sender (now) | Public | Public | Open, rate limited, one inbox only |
| A real sending domain | This device's events only | By private link | Closed unless `PUBLIC_UPLOADS=yes` |

## Known limits

- **Resend delivers to guests only from a verified domain.** `onboarding@resend.dev` reaches the account owner alone, so in that mode the desk refuses a list with more than one inbox.
- **Resend's free plan is 100 emails a day, and received replies count.** The preflight reserves 7 per guest (5 sends, 2 replies), so it accepts about 14 guests. A 120 guest event needs a paid plan; set `DAILY_SEND_LIMIT` to match.
- **Resend refuses `example.com` and `test.com` addresses**, so replace the template's sample row before a live upload.
- **Replies can be misread.** The confidence gate and the single clarification contain it. `npm run eval` measures it.
- **Gemini's free tier may use submitted text to improve Google's products.** Replies can mention health (allergies). Use a paid key for real guests.
- **Vercel Hobby is for non commercial use.** Move to Pro before the agency runs it for clients.

The ribbon renders and stickers were made for this project. Fonts: Bowlby One and Inter, the free stand-ins for Lateral and Aeonik Pro.
