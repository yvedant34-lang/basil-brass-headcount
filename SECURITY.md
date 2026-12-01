# Security and personal data

## Keys

- No key is in this repository or its history. `gitleaks` runs on every push.
- Keys live in `.env.local` (git-ignored, owner-readable), Vercel (write-only "sensitive" variables), GitHub Actions secrets and Supabase Vault.
- `npm run setup` reads them with hidden input, passes them over stdin and never prints them.
- No variable starts with `NEXT_PUBLIC_`, so nothing reaches the browser. Server modules import `server-only`.
- The database password is generated locally; Postgres receives only its SCRAM verifier.
- `demo-passcode` and `demo-cron-secret-…` belong to the in-memory demo server, which exists only in development.

## Access

- Uploads, event pages, CSVs and the reply lab need the passcode. It is compared in constant time and rate limited. The session is a signed, HttpOnly, SameSite=Strict cookie that lasts 12 hours.
- `/api/tick` needs `CRON_SECRET`. `/api/health` shows which check failed, never why in the provider's words.
- The app's database login cannot change the schema, and the schema is not exposed over REST.
- Files are capped at 1 MB and 200 guests. CSV cells that could run as formulas are defused.
- The public simulator runs fixed scenarios in memory.

## Personal data

Names, email addresses, replies and allergies are stored. Allergies are health data. They are shown only behind the passcode. Resend carries the email and keeps it for 30 days. Reply text, with quotes and signatures removed, is sent to the chosen model provider; the guest's address and name are not added to it. Gemini's free tier may use submitted text to improve Google's products, so use a paid key for real guests.

To erase an event, delete its row in `basil.events`; guests, messages, classifications and audit rows go with it.

## Reporting

Open a private security advisory on the GitHub repository.
