import { countDietary } from "./dietary";
import type { EventRow, GuestRow } from "./types";

type Line = Pick<GuestRow, "code" | "position" | "finalStatus" | "seats" | "people">;
const inRosterOrder = <T extends Line>(gs: readonly T[]): T[] => [...gs].sort((a, b) => a.position - b.position);
export const seatedPeople = (gs: readonly Line[]) =>
  inRosterOrder(gs).filter((g) => g.finalStatus === "ATTENDING").flatMap((g) => g.people);

/** The exact body of the Final headcount email. Nothing else may be added to it. */
export function finalHeadcountBody(guests: readonly Line[]): string {
  const ordered = inRosterOrder(guests);
  const lines = ordered.map((g) => `${g.code} | ${g.finalStatus} | ${g.seats}`);
  const total = ordered.reduce((n, g) => n + g.seats, 0);
  const diet = countDietary(seatedPeople(guests)).map(([label, n]) => `DIETARY | ${label} | ${n}`);
  return [...lines, "", `TOTAL HEADCOUNT | ${total}`, ...diet].join("\n");
}

/** Reconciliation lock: every reason the Final headcount must not go out. Empty means it is safe. */
export function reconcile(event: Pick<EventRow, "capacity">, guests: readonly Line[], body: string): string[] {
  const errors: string[] = [];
  const total = guests.reduce((n, g) => n + g.seats, 0);
  if (total > event.capacity) errors.push(`seats used (${total}) exceed venue capacity (${event.capacity})`);
  for (const g of guests) {
    if (!g.finalStatus) errors.push(`${g.code} has no final status`);
    if (g.finalStatus === "ATTENDING" ? g.seats !== g.people.length || g.seats < 1 : g.seats !== 0) errors.push(`${g.code} has the wrong number of seats`);
  }
  const rows = body.split("\n");
  const sum = (prefix: RegExp) => rows.filter((r) => prefix.test(r)).reduce((n, r) => n + Number(r.split(" | ").at(-1)), 0);
  const guestRows = rows.slice(0, rows.indexOf(""));
  if (guestRows.length !== guests.length) errors.push("there is not exactly one line per guest");
  if (sum(/^TOTAL HEADCOUNT/) !== total) errors.push("the total line does not match the seats used");
  if (guestRows.reduce((n, r) => n + Number(r.split(" | ").at(-1)), 0) !== total) errors.push("guest lines do not add up to the total");
  if (sum(/^DIETARY/) !== total) errors.push("dietary counts do not add up to the total");
  return errors;
}

const csvCell = (v: string | number) => {
  const s = String(v);
  // A leading = + - @ would run as a formula when the host opens the file in Excel.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
const csv = (rows: (string | number)[][]) => rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

export function finalCsv(guests: readonly (Line & Pick<GuestRow, "name" | "vip">)[]): string {
  return csv([["guest_id", "name", "vip", "status", "seats"],
    ...inRosterOrder(guests).map((g) => [g.code, g.name, g.vip ? "yes" : "no", g.finalStatus ?? "", g.seats])]);
}
/** One row per seated person, for the host to forward. This is where allergies live. */
export function kitchenCsv(guests: readonly (Line & Pick<GuestRow, "name">)[]): string {
  const rows = inRosterOrder(guests).filter((g) => g.finalStatus === "ATTENDING").flatMap((g) =>
    g.people.map((p, i) => [g.code, i === 0 ? g.name : `Guest of ${g.name} (${i})`, p.meal ?? "not stated", p.restrictions.join("; "), p.allergies.join("; "), p.words]));
  return csv([["guest_id", "person", "meal", "other_requirements", "allergies", "guest_words"], ...rows]);
}
