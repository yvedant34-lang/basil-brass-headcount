export type EventStatus = "validating" | "running" | "closing" | "closed" | "rejected";

/** Live status while the window is open. The four labels in the Final headcount are FinalStatus. */
export type GuestStatus = "INVITED" | "UNCLEAR" | "ATTENDING" | "DECLINED" | "OPTED_OUT";
export type FinalStatus = "ATTENDING" | "DECLINED" | "WAITLISTED" | "NO_REPLY";

export type GuestEmailKind = "invite" | "reminder_1" | "reminder_2" | "clarification" | "waitlist";
export type HostEmailKind = "final_headcount" | "escalation" | "rejection";
export type EmailKind = GuestEmailKind | HostEmailKind;
export const GUEST_KINDS: readonly GuestEmailKind[] = ["invite", "reminder_1", "reminder_2", "clarification", "waitlist"];
export const HOST_KINDS: readonly HostEmailKind[] = ["final_headcount", "escalation", "rejection"];

export const MEALS = ["vegetarian", "non vegetarian", "both", "jain", "vegan", "eggetarian"] as const;
export type Meal = (typeof MEALS)[number];

/** One seat. The first person in a party is always the guest. */
export interface Person {
  role: "guest" | "plus_one";
  meal: Meal | null;
  /** Non-allergy requirements, e.g. "gluten free". Counted in the DIETARY lines. */
  restrictions: string[];
  /** Dashboard and kitchen sheet only. */
  allergies: string[];
  /** What the guest actually wrote about this person's food. */
  words: string;
}

export interface EventRow {
  id: string;
  code: string;
  name: string;
  capacity: number;
  hostEmail: string;
  gapMinutes: number;
  windowMinutes: number;
  t0: Date | null;
  closeAt: Date | null;
  status: EventStatus;
  fileHash: string;
  createdAt: Date;
  closedAt: Date | null;
  archivedAt: Date | null;
  /** Set when the reconciliation lock refused to send the Final headcount. */
  holdReason: string | null;
}

export interface GuestRow {
  id: string;
  eventId: string;
  code: string;
  position: number;
  name: string;
  email: string;
  vip: boolean;
  token: string;
  status: GuestStatus;
  people: Person[];
  optedOut: boolean;
  unreachable: boolean;
  remindersSent: number;
  clarificationSent: boolean;
  invitedAt: Date | null;
  lastEmailedAt: Date | null;
  lastReplyAt: Date | null;
  attendingSince: Date | null;
  finalStatus: FinalStatus | null;
  seats: number;
  /** Something a human should look at, e.g. an allergy the model did not extract. */
  reviewNote: string | null;
}

export type SendState = "queued" | "sending" | "sent" | "failed" | "cancelled";

export interface MessageRow {
  id: string;
  eventId: string | null;
  guestId: string | null;
  direction: "out" | "in";
  kind: EmailKind | "reply" | "auto_reply" | "bounce" | "unmatched" | "late_reply";
  recipient: string;
  sender: string;
  subject: string;
  body: string;
  messageId: string | null;
  state: SendState | "received" | "pending" | "processed";
  attempts: number;
  error: string | null;
  createdAt: Date;
  claimedAt: Date | null;
  sentAt: Date | null;
}

export interface AuditRow {
  id: string;
  eventId: string | null;
  guestId: string | null;
  change: string;
  reason: string;
  at: Date;
}
