# Live run

**1 December 2026, event LIVE-12011137.** A real event on the production site: real emails through Resend, real replies sent from an inbox, read by Gemini. Five guests and the host shared one inbox, because Resend's test sender reaches only the account owner. Reminder gap 3 minutes, window 15 minutes, capacity 10.

## Result

Subject: `[LIVE-12011137] ESCALATION [G005]`

```
G005 (Silent VIP, ***@gmail.com) is a VIP and did not reply before the RSVP window closed. They are not counted in the headcount. This is your call.
```

Subject: `[LIVE-12011137] Final headcount`

```
G001 | ATTENDING | 2
G002 | DECLINED | 0
G003 | ATTENDING | 1
G004 | DECLINED | 0
G005 | NO_REPLY | 0

TOTAL HEADCOUNT | 3
DIETARY | vegetarian | 1
DIETARY | no requirement given | 2
```

Both reached the host's inbox, the escalation first. The address is masked here only.

## What the guests wrote and how it was read

| Guest | Reply | Read as |
|---|---|---|
| G001 | Yes, will bring my wife. She's vegetarian. | clear yes, party of 2, one vegetarian |
| G002 | Can't make it, sorry. | clear no |
| G003 | maybe, let me check | unclear, one clarification |
| G003 | haan aa raha hoon, akela | clear yes, alone |
| G004 | Please stop emailing me. | opt out (phrase rule; the model's confidence was 0.5) |
| G005 | no reply | escalated |

## Times, in minutes after the first invite

| Event | Due | Happened |
|---|---|---|
| Invites G001, G003 | 0 | 0.00 |
| Invites G002, G004, G005 | 0 | **3.26** (see below) |
| Reminder to G001 and G003 | 3.00 | 3.27, 3.28 |
| Clarification to G003 | after the 3.60 reply | 3.78 |
| Reminder to G004 and G005 | 3 after their invite, 6.26 | 6.73, 6.74 |
| Window closes | 15.00 | closed 15.23 |
| Escalation, Final headcount | at the close | 15.24, 15.25 |

Reminders and the close leave on the next 30 second tick, so up to half a minute after they are due. G005 got one reminder, not two: the second fell due as G004's opt out arrived, and an opt out silences the whole address.

## What went wrong, and the fix

Three of the five invites left 3 minutes 15 seconds late. The app's database driver was pipelining queries, which Supabase's transaction pooler does not support, so three simultaneous sends hung before reaching Resend. The recovery rule found them after 3 minutes and sent them once, with no duplicates. The fix (`max_pipeline: 1`) was deployed during the run. Reproduced against the live database: 0 of 120 operations finished before, 120 of 120 after. `npm run db:check` now covers it.

The invites have not been sent live again since the fix.
