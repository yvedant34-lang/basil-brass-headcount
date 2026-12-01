import ExcelJS from "exceljs";
import { EXPECTED_WINDOW_MINUTES, MAX_GUESTS } from "@/domain/constants";
import { oneLine } from "@/domain/emails";
import { EVENT_COLUMNS as E, EVENT_SHEET, GUEST_COLUMNS as G, GUEST_SHEET } from "./columns";

export interface RosterGuest { code: string; name: string; email: string; vip: boolean }
export interface RosterEvent { code: string; name: string; capacity: number; hostEmail: string; gapMinutes: number; windowMinutes: number }
export interface ParseResult {
  errors: string[];
  warnings: string[];
  /** Present only when there are no errors. */
  roster: { event: RosterEvent; guests: RosterGuest[] } | null;
  /** Best effort, so a rejection can still name the event and reach the host. */
  eventCode: string;
  eventName: string;
  hostEmail: string | null;
}

const EMAIL = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;
export const isEmail = (s: string) =>
  s.length <= 254 && EMAIL.test(s) && !s.includes("..") && !s.startsWith(".") && !s.includes(".@") && s.indexOf("@") <= 64;

/** Excel cells can be plain, rich text, hyperlinks or formulas. All of them become trimmed text. */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString();
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if ("error" in o) return "";
    if ("richText" in o) return (o.richText as { text: string }[]).map((r) => r.text).join("").trim();
    if ("result" in o || "formula" in o || "sharedFormula" in o) return cellText(o.result);
    if ("text" in o) return cellText(o.text);
    return "";
  }
  return String(v).replace(/[​-‍﻿ ]/g, " ").trim();
}

const key = (s: string) => s.trim().toLowerCase();

interface SheetRow { row: number; get(column: string): string }
function readSheet(ws: ExcelJS.Worksheet): { headers: Set<string>; rows: SheetRow[] } {
  const at = new Map<string, number>();
  ws.getRow(1).eachCell((c, col) => { const h = key(cellText(c.value)); if (h && !at.has(h)) at.set(h, col); });
  const rows: SheetRow[] = [];
  ws.eachRow((r, n) => {
    if (n === 1) return;
    const get = (column: string) => { const col = at.get(key(column)); return col ? cellText(r.getCell(col).value) : ""; };
    if ([...at.keys()].some((h) => get(h) !== "")) rows.push({ row: n, get });
  });
  return { headers: new Set(at.keys()), rows };
}

const YES = new Set(["yes", "y", "true", "1"]);
const NO = new Set(["no", "n", "false", "0"]);
const wholeAboveZero = (s: string) => (/^\d+(\.0+)?$/.test(s) && Number(s) > 0 && Number(s) <= 1_000_000 ? Number(s) : null);

export async function parseRoster(file: Uint8Array): Promise<ParseResult> {
  const out: ParseResult = { errors: [], warnings: [], roster: null, eventCode: "", eventName: "", hostEmail: null };
  const wb = new ExcelJS.Workbook();
  try {
    const copy = new Uint8Array(file);
    await wb.xlsx.load(copy.buffer as ArrayBuffer);
  } catch {
    out.errors.push("The file could not be opened. Upload an .xlsx file made from the template.");
    return out;
  }
  const sheet = (name: string) => wb.worksheets.find((w) => key(w.name) === key(name));
  const guestWs = sheet(GUEST_SHEET);
  const eventWs = sheet(EVENT_SHEET);
  const event = eventWs ? readEvent(eventWs, out) : (out.errors.push(`${EVENT_SHEET} sheet: the sheet is missing.`), null);
  const guests = guestWs ? readGuests(guestWs, out) : (out.errors.push(`${GUEST_SHEET} sheet: the sheet is missing.`), []);
  if (event) warnTiming(event, out);
  if (!out.errors.length && event) out.roster = { event, guests };
  return out;
}

function missingColumns(sheetName: string, headers: Set<string>, columns: Record<string, string>, out: ParseResult) {
  for (const c of Object.values(columns)) if (!headers.has(key(c))) out.errors.push(`${sheetName} sheet, row 1: the column "${c}" is missing.`);
}

function readEvent(ws: ExcelJS.Worksheet, out: ParseResult): RosterEvent | null {
  const { headers, rows } = readSheet(ws);
  missingColumns(EVENT_SHEET, headers, E, out);
  if (rows.length !== 1) out.errors.push(`${EVENT_SHEET} sheet: expected exactly one event row below the headers, found ${rows.length}.`);
  const r = rows[0];
  if (!r) return null;
  const at = `${EVENT_SHEET} sheet, row ${r.row}`;
  const fail = (m: string) => { out.errors.push(`${at}: ${m}`); };

  const code = oneLine(r.get(E.id));
  const name = oneLine(r.get(E.name));
  const host = r.get(E.host);
  if (!code) fail("event ID is missing.");
  else if (/[[\]]/.test(code) || code.length > 60) fail("event ID must be under 60 characters and cannot contain square brackets.");
  if (!name) fail("event name is missing.");
  if (!host) fail("host email is missing.");
  else if (!isEmail(host)) fail(`host email "${host}" is not a valid email address.`);
  const num = (column: string, label: string) => {
    const raw = r.get(column);
    const n = wholeAboveZero(raw);
    if (n === null) fail(`${label} must be a whole number above zero${raw ? ` (found "${raw}")` : " (it is missing)"}.`);
    return n ?? 0;
  };
  const capacity = num(E.capacity, "venue capacity");
  const gapMinutes = num(E.gap, "reminder gap minutes");
  const windowMinutes = num(E.window, "RSVP window minutes");

  out.eventCode = code;
  out.eventName = name;
  // With several event rows we cannot know which host is meant, so nobody is emailed.
  out.hostEmail = rows.length === 1 && isEmail(host) ? host : null;
  return { code, name, capacity, hostEmail: host, gapMinutes, windowMinutes };
}

function readGuests(ws: ExcelJS.Worksheet, out: ParseResult): RosterGuest[] {
  const { headers, rows } = readSheet(ws);
  missingColumns(GUEST_SHEET, headers, G, out);
  if (!rows.length) out.errors.push(`${GUEST_SHEET} sheet: the guest list is empty.`);
  if (rows.length > MAX_GUESTS) out.errors.push(`${GUEST_SHEET} sheet: ${rows.length} guests, but the most one roster can hold is ${MAX_GUESTS}.`);
  const firstRow = new Map<string, number>();
  const firstEmail = new Map<string, string>();

  return rows.map((r) => {
    const code = oneLine(r.get(G.id));
    const name = oneLine(r.get(G.name));
    const email = r.get(G.email);
    const vipRaw = key(r.get(G.vip));
    const who = `${GUEST_SHEET} sheet, row ${r.row}${code ? ` (${code})` : ""}`;

    if (!code) out.errors.push(`${who}: guest ID is missing.`);
    else if (/[|[\]]/.test(code) || code.length > 60) out.errors.push(`${who}: guest ID must be under 60 characters and cannot contain | or square brackets.`);
    else if (firstRow.has(key(code))) out.errors.push(`${who}: guest ID is already used on row ${firstRow.get(key(code))}.`);
    else firstRow.set(key(code), r.row);

    if (!email) out.errors.push(`${who}: email is missing.`);
    else if (!isEmail(email)) out.errors.push(`${who}: email "${email}" is not a valid email address.`);
    else if (firstEmail.has(key(email))) out.warnings.push(`${who}: shares an email address with ${firstEmail.get(key(email))}. Each will get their own email.`);
    else firstEmail.set(key(email), code || `row ${r.row}`);

    if (!name) out.warnings.push(`${who}: name is blank, so the email will say "Dear guest".`);
    if (!vipRaw) out.warnings.push(`${who}: VIP is blank, treated as not a VIP.`);
    else if (!YES.has(vipRaw) && !NO.has(vipRaw)) out.errors.push(`${who}: VIP value "${r.get(G.vip)}" is not recognised. Use Yes or No.`);
    return { code, name, email, vip: YES.has(vipRaw) };
  });
}

function warnTiming(e: RosterEvent, out: ParseResult) {
  if (e.windowMinutes > EXPECTED_WINDOW_MINUTES) out.warnings.push(`${EVENT_SHEET} sheet: the RSVP window is ${e.windowMinutes} minutes. The owner expects the headcount within ${EXPECTED_WINDOW_MINUTES}.`);
  if (e.gapMinutes && e.windowMinutes && e.gapMinutes >= e.windowMinutes) out.warnings.push(`${EVENT_SHEET} sheet: the reminder gap (${e.gapMinutes}) is not shorter than the window (${e.windowMinutes}), so no reminder can go out.`);
}
