import { NO_EVENT_ID } from "./constants";
import type { EmailKind, EventRow, GuestRow } from "./types";

/** Header safety: a name from a spreadsheet must never start a new line. */
export const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").replace(/\s+/g, " ").trim();

type Ev = Pick<EventRow, "code" | "name">;
type Gu = Pick<GuestRow, "code" | "name" | "email">;
const tag = (code: string) => `[${oneLine(code) || NO_EVENT_ID}]`;

export function subjectFor(kind: EmailKind, event: Ev, guestCode = ""): string {
  const name = oneLine(event.name);
  switch (kind) {
    case "invite": return `${tag(event.code)} You're invited: ${name}. Please reply`;
    case "reminder_1":
    case "reminder_2": return `${tag(event.code)} Reminder: please reply for ${name}`;
    case "clarification": return `${tag(event.code)} Quick check on your reply for ${name}`;
    case "waitlist": return `${tag(event.code)} You are on the waitlist for ${name}`;
    case "rejection": return `${tag(event.code)} Guest list rejected: action needed`;
    case "escalation": return `${tag(event.code)} ESCALATION [${oneLine(guestCode)}]`;
    case "final_headcount": return `${tag(event.code)} Final headcount`;
  }
}

const SIGN = "Team Basil & Brass";
const hello = (g: Gu) => `Dear ${oneLine(g.name) || "guest"},`;
const MEAL_Q = "What would each of you like to eat: veg, non veg, both, or Jain?";
const ALLERGY_Q = "Does anyone have an allergy or any other dietary requirement?";

export function guestBody(kind: "invite" | "reminder_1" | "reminder_2" | "clarification" | "waitlist", event: Ev, g: Gu): string {
  const name = oneLine(event.name);
  const lines: Record<typeof kind, string[]> = {
    invite: [hello(g), "", `You are invited to ${name}. Just reply to this email in your own words:`, "",
      "Are you coming?", "Are you bringing anyone, and if so how many people?", MEAL_Q, ALLERGY_Q],
    reminder_1: [hello(g), "", `We have not heard from you about ${name} yet. A short reply is enough:`, "",
      "Are you coming?", "Are you bringing anyone, and if so how many people?", `${MEAL_Q} Any allergies?`],
    reminder_2: [hello(g), "", `This is our last reminder for ${name}. A short reply is enough:`, "",
      "Are you coming?", "Are you bringing anyone, and if so how many people?", `${MEAL_Q} Any allergies?`],
    clarification: [hello(g), "", `Thank you for your reply about ${name}. We want to be sure we have it right:`, "",
      "Are you definitely coming, yes or no?", "Exactly how many people are you bringing, if any?", `${MEAL_Q} Any allergies?`, "",
      "If we do not get a clear answer before replies close, we will count you as not attending."],
    waitlist: [hello(g), "", `Thank you for replying about ${name}.`,
      "The venue is full. You are on the waitlist and you do not currently have a seat.", "We are sorry that we could not seat your party."],
  };
  return [...lines[kind], "", SIGN].join("\n");
}

export const escalationBody = (g: Gu) =>
  `${g.code} (${oneLine(g.name) || "no name given"}, ${g.email}) is a VIP and did not reply before the RSVP window closed. They are not counted in the headcount. This is your call.`;

export function rejectionBody(code: string, problems: readonly string[]): string {
  return [`Your guest list for ${oneLine(code) || "an event with no event ID"} was not accepted. No emails have been sent to guests.`, "", "Problems found:",
    ...problems.map((p, i) => `${i + 1}. ${oneLine(p)}`), "", "Fix these and upload the file again."].join("\n");
}
