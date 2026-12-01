import { allocateSeats } from "@/domain/allocate";
import { escalationBody, guestBody, subjectFor } from "@/domain/emails";
import { finalHeadcountBody, reconcile } from "@/domain/headcount";
import { canSend } from "@/domain/policy";
import type { EventRow, GuestRow } from "@/domain/types";
import { policyView } from "./send";
import type { CloseWrite } from "./store";

/** Pure: everything the close writes. Runs inside the store's locked transaction. */
export function computeClose(event: EventRow, guests: GuestRow[], now: Date, unresolvedPending: ReadonlySet<string> = new Set()): CloseWrite {
  // A reply that arrived in time but could never be read is a reply: unclear, not silence.
  const effective = guests.map((g) => (g.status === "INVITED" && unresolvedPending.has(g.id) ? { ...g, status: "UNCLEAR" as const } : g));
  const outcome = allocateSeats(effective, event.capacity);
  const final = effective.map((g) => ({ ...g, ...outcome.get(g.id)! }));
  const messages: CloseWrite["messages"] = [];
  const toHost = { eventId: event.id, recipient: event.hostEmail };

  for (const g of final.filter((x) => x.vip && x.finalStatus === "NO_REPLY")) {
    messages.push({ ...toHost, guestId: g.id, kind: "escalation", subject: subjectFor("escalation", event, g.code), body: escalationBody(g) });
  }
  for (const g of final.filter((x) => x.finalStatus === "WAITLISTED")) {
    if (canSend(policyView(g, event, final, new Set()), "waitlist", now).ok)
      messages.push({ eventId: event.id, guestId: g.id, recipient: g.email, kind: "waitlist", subject: subjectFor("waitlist", event), body: guestBody("waitlist", event, g) });
  }
  const body = finalHeadcountBody(final);
  const problems = reconcile(event, final, body);
  if (!problems.length) messages.push({ ...toHost, guestId: null, kind: "final_headcount", subject: subjectFor("final_headcount", event), body });

  return {
    guests: final.map((g) => ({ id: g.id, finalStatus: g.finalStatus, seats: g.seats })),
    messages,
    audit: final.map((g) => ({ guestId: g.id, change: `closed as ${g.finalStatus} (${g.seats} seats)`, reason: closeReason(g) })),
    holdReason: problems.length ? problems.join("; ") : null,
  };
}

function closeReason(g: GuestRow): string {
  switch (g.finalStatus) {
    case "ATTENDING": return `${g.vip ? "VIP parties are seated first" : "seated in reply order"}; party of ${g.people.length}`;
    case "WAITLISTED": return `party of ${g.people.length} did not fit in the seats left`;
    case "NO_REPLY": return g.unreachable ? "address bounced, no reply received" : "no reply before the window closed";
    default: return g.status === "UNCLEAR" ? "still unclear when the window closed" : g.status === "OPTED_OUT" ? "asked to be left alone" : "said no";
  }
}
