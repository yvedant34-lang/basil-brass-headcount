import type { EmailKind, GuestRow, MessageRow } from "@/domain/types";

export const newGuestDefaults = (): Omit<GuestRow, "id" | "eventId" | "code" | "position" | "name" | "email" | "vip" | "token"> => ({
  status: "INVITED", people: [], optedOut: false, unreachable: false, remindersSent: 0, clarificationSent: false, invitedAt: null,
  lastEmailedAt: null, lastReplyAt: null, attendingSince: null, finalStatus: null, seats: 0, reviewNote: null,
});

/** Within one event, a lower rank always leaves before a higher one: escalations, then waitlist notices, then the Final headcount. */
export function sendRank(kind: MessageRow["kind"]): number {
  return ({ escalation: 1, waitlist: 2, final_headcount: 3 } as Partial<Record<EmailKind | string, number>>)[kind] ?? 0;
}

export function markSentPatch(g: GuestRow, kind: MessageRow["kind"], at: Date): Partial<GuestRow> {
  switch (kind) {
    case "invite": return { invitedAt: at, lastEmailedAt: at };
    case "reminder_1":
    case "reminder_2": return { remindersSent: g.remindersSent + 1, lastEmailedAt: at };
    case "clarification": return { clarificationSent: true, lastEmailedAt: at };
    case "waitlist": return { lastEmailedAt: at };
    default: return {};
  }
}
