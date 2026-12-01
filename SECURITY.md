# Security and personal data

## Keys

- No key is in this repository or its history. `gitleaks` runs on every push.
- Keys live in `.env.local` (git-ignored, owner-readable), Vercel (write-only "sensitive" variables), GitHub Actions secrets and Supabase Vault.
- `npm run setup` reads them with hidden input, passes them over stdin and never prints them.
- No variable starts with `NEXT_PUBLIC_`, so nothing reaches the browser. Server modules import `server-only`.
- The database password is generated locally; Postgres receives only its SCRAM verifier.
- `demo-cron-secret-…` belongs to the in-memory demo server, which exists only in development.

## Access

- **There is no passcode (owner's decision, 1 Dec 2026).** While Resend's test sender is in use, the events list, event pages, CSVs and uploads are public. The desk can then email one inbox only and holds no one else's data, so treat everything uploaded in this mode as public.
- **With a real sending domain** the events list closes, an event is reached only by its unguessable link, and uploads stay closed unless `PUBLIC_UPLOADS=yes`. Opening them lets anyone with the address email people as Basil & Brass; put sign-in in front first.
- Anyone with an event's link can see guest names, addresses, replies and allergies, download the CSVs, retry failed emails and archive a closed event.
- Uploads and actions are rate limited and refused from other websites. Event pages are not indexed and send no referrer.
- `/api/tick` needs `CRON_SECRET`. `/api/health` shows which check failed, never why in the provider's words.
- The app's database login cannot change the schema, and the schema is not exposed over REST.
- Files are capped at 1 MB and 200 guests. CSV cells that could run as formulas are defused.
- The public simulator runs fixed scenarios in memory.

## Personal data

Names, email addresses, replies and allergies are stored. Allergies are health data. Who can see them is set out above. Resend carries the email and keeps it for 30 days. Reply text, with quotes and signatures removed, is sent to the chosen model provider; the guest's address and name are not added to it. Gemini's free tier may use submitted text to improve Google's products, so use a paid key for real guests.

To erase an event, delete its row in `basil.events`; guests, messages, classifications and audit rows go with it.

## Reporting

Open a private security advisory on the GitHub repository.
