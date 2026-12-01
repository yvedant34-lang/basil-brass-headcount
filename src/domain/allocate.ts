import { UNRESOLVED_STATUS } from "./constants";
import type { FinalStatus, GuestRow } from "./types";

export type SeatInput = Pick<GuestRow, "id" | "position" | "vip" | "status" | "people" | "attendingSince">;
export interface Outcome { finalStatus: FinalStatus; seats: number }

const byReplyOrder = (a: SeatInput, b: SeatInput) =>
  (a.attendingSince?.getTime() ?? Infinity) - (b.attendingSince?.getTime() ?? Infinity) || a.position - b.position;

/** Seat whole parties: VIPs in reply order, then everyone else in reply order. A party is never split. */
export function allocateSeats(guests: readonly SeatInput[], capacity: number): Map<string, Outcome> {
  const out = new Map<string, Outcome>();
  const coming = guests.filter((g) => g.status === "ATTENDING");
  let left = capacity;
  for (const vip of [true, false]) {
    for (const g of coming.filter((c) => c.vip === vip).sort(byReplyOrder)) {
      const size = g.people.length;
      const fits = size <= left;
      if (fits) left -= size;
      out.set(g.id, fits ? { finalStatus: "ATTENDING", seats: size } : { finalStatus: "WAITLISTED", seats: 0 });
    }
  }
  for (const g of guests) {
    if (g.status === "DECLINED" || g.status === "OPTED_OUT") out.set(g.id, { finalStatus: "DECLINED", seats: 0 });
    if (g.status === "UNCLEAR") out.set(g.id, { finalStatus: UNRESOLVED_STATUS, seats: 0 });
    if (g.status === "INVITED") out.set(g.id, { finalStatus: "NO_REPLY", seats: 0 });
  }
  return out;
}
