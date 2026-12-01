import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseRoster, isEmail } from "@/roster/parse";
import { TEMPLATE, xlsx } from "./helpers";

const EV = ["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45];
const ev = (i: number, v: unknown) => [EV.map((x, k) => (k === i ? v : x)) as never];
const G = (o: Partial<Record<"id" | "name" | "email" | "vip", unknown>> = {}) => ["id" in o ? o.id : "G009", o.name ?? "A B", "email" in o ? o.email : "a@example.com", "vip" in o ? o.vip : "No"] as never;
const errors = async (x: Parameters<typeof xlsx>[0]) => (await parseRoster(await xlsx(x))).errors;

describe("the real template", () => {
  it("parses with its exact sheets, headers and sample row", async () => {
    const r = await parseRoster(readFileSync(TEMPLATE));
    expect(r.errors).toEqual([]);
    expect(r.roster).toEqual({
      event: { code: "EV-01", name: "Annual Client Dinner", capacity: 60, hostEmail: "host@example.com", gapMinutes: 15, windowMinutes: 45 },
      guests: [{ code: "G001", name: "Neha Joshi", email: "neha.joshi@example.com", vip: true }],
    });
  });
});

describe("rule 11: a file that is incomplete or does not make sense is rejected", () => {
  const cases: [string, Parameters<typeof xlsx>[0], RegExp][] = [
    ["guest sheet missing", { guests: null }, /Guests sheet: the sheet is missing/],
    ["event sheet missing", { event: null }, /Event sheet: the sheet is missing/],
    ["both sheets missing", { guests: null, event: null }, /Guests sheet: the sheet is missing/],
    ["empty guest list", { guests: [] }, /guest list is empty/],
    ["guest with no email", { guests: [G({ email: null })] }, /row 2 \(G009\): email is missing/],
    ["guest with a blank email", { guests: [G({ email: "   " })] }, /email is missing/],
    ["guest with an invalid email", { guests: [G({ email: "not-an-email" })] }, /not a valid email/],
    ["guest with two emails in one cell", { guests: [G({ email: "a@example.com, b@example.com" })] }, /not a valid email/],
    ["email with a header injection", { guests: [G({ email: "a@example.com\nBcc: caterer@example.com" })] }, /not a valid email/],
    ["duplicate guest ID", { guests: [G(), G({ email: "b@example.com" })] }, /row 3 \(G009\): guest ID is already used on row 2/],
    ["duplicate guest ID in another case", { guests: [G(), G({ id: " g009 ", email: "b@example.com" })] }, /already used/],
    ["blank guest ID", { guests: [G({ id: null })] }, /guest ID is missing/],
    ["guest ID that would break the line format", { guests: [G({ id: "G|1" })] }, /cannot contain/],
    ["unknown VIP value", { guests: [G({ vip: "maybe" })] }, /VIP value "maybe" is not recognised/],
    ["no event row", { event: [] }, /exactly one event row/],
    ["two event rows", { event: [EV, EV] as never }, /exactly one event row/],
    ["no host email", { event: ev(3, null) }, /Event sheet, row 2: host email is missing/],
    ["invalid host email", { event: ev(3, "host@") }, /host email "host@" is not a valid/],
    ["blank event ID", { event: ev(0, "") }, /event ID is missing/],
    ["blank event name", { event: ev(1, "") }, /event name is missing/],
    ["capacity zero", { event: ev(2, 0) }, /venue capacity must be a whole number/],
    ["capacity negative", { event: ev(2, -5) }, /venue capacity/],
    ["capacity fractional", { event: ev(2, 10.5) }, /venue capacity/],
    ["capacity text", { event: ev(2, "lots") }, /venue capacity.*found "lots"/],
    ["capacity missing", { event: ev(2, null) }, /venue capacity.*it is missing/],
    ["gap zero", { event: ev(4, 0) }, /reminder gap minutes/],
    ["gap text", { event: ev(4, "soon") }, /reminder gap minutes/],
    ["window missing", { event: ev(5, null) }, /RSVP window minutes/],
    ["window fractional", { event: ev(5, 1.5) }, /RSVP window minutes/],
    ["missing guest column", { guestHeaders: ["guest_id", "name", "mail", "vip"] }, /column "email" is missing/],
    ["missing event column", { eventHeaders: ["event_id", "event_name", "cap", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"] }, /column "venue_capacity" is missing/],
    ["more than 200 guests", { guests: Array.from({ length: 201 }, (_, i) => G({ id: `G${i}`, email: `g${i}@example.com` })) }, /most one roster can hold is 200/],
  ];
  it.each(cases)("%s", async (_n, file, want) => {
    const r = await parseRoster(await xlsx(file));
    expect(r.roster).toBeNull();
    expect(r.errors.join("\n")).toMatch(want);
  });
  it("a file that is not a workbook", async () => {
    expect((await parseRoster(new TextEncoder().encode("hello"))).errors[0]).toMatch(/could not be opened/);
  });
  it("reports every problem at once, with sheet and row", async () => {
    const e = await errors({ guests: [G({ email: null }), G({ id: "G010", vip: "x" })], event: ev(3, null) });
    expect(e).toHaveLength(3);
    for (const line of e) expect(line).toMatch(/sheet, row \d/);
  });
});

describe("accepted with care", () => {
  it.each([["Yes", true], ["y", true], ["TRUE", true], [true, true], [1, true], ["1", true], ["no", false], ["N", false], [false, false], [0, false]])("VIP value %s", async (v, want) => {
    expect((await parseRoster(await xlsx({ guests: [G({ vip: v })] }))).roster!.guests[0]!.vip).toBe(want);
  });
  it("blank VIP is not VIP, with a warning", async () => {
    const r = await parseRoster(await xlsx({ guests: [G({ vip: null })] }));
    expect(r.roster!.guests[0]!.vip).toBe(false);
    expect(r.warnings.join()).toMatch(/VIP is blank/);
  });
  it("headers and sheet names ignore case and spaces", async () => {
    expect((await parseRoster(await xlsx({ names: [" guests ", "EVENT"], guestHeaders: [" Guest_ID", "NAME ", "Email", "VIP"] }))).errors).toEqual([]);
  });
  it("column order does not matter and blank rows are skipped", async () => {
    const r = await parseRoster(await xlsx({ guestHeaders: ["vip", "email", "guest_id", "name"], guests: [["No", "a@example.com", "G1", "A"], [null, null, null, null], ["Yes", "b@example.com", "G2", "B"]] }));
    expect(r.roster!.guests.map((g) => [g.code, g.vip])).toEqual([["G1", false], ["G2", true]]);
  });
  it("hyperlinked, rich text and formula cells read as plain text", async () => {
    const r = await parseRoster(await xlsx({ guests: [G({ email: { text: "a@example.com", hyperlink: "mailto:a@example.com" } }), G({ id: "G2", email: { richText: [{ text: "b@" }, { text: "example.com" }] } }), G({ id: "G3", email: { formula: "A1", result: "c@example.com" } })] }));
    expect(r.roster!.guests.map((g) => g.email)).toEqual(["a@example.com", "b@example.com", "c@example.com"]);
  });
  it("whole numbers typed as text are fine", async () => {
    expect((await parseRoster(await xlsx({ event: ev(2, "60") }))).roster!.event.capacity).toBe(60);
  });
  it("warns, but accepts, a window over 120 minutes", async () => {
    const r = await parseRoster(await xlsx({ event: ev(5, 121) }));
    expect(r.errors).toEqual([]); expect(r.warnings.join()).toMatch(/121 minutes/);
  });
  it("warns, but accepts, a gap that leaves no room for a reminder", async () => {
    const r = await parseRoster(await xlsx({ event: ev(4, 45) }));
    expect(r.errors).toEqual([]); expect(r.warnings.join()).toMatch(/no reminder can go out/);
  });
  it("warns, but accepts, a shared address", async () => {
    const r = await parseRoster(await xlsx({ guests: [G(), G({ id: "G2", email: "A@Example.com" })] }));
    expect(r.errors).toEqual([]); expect(r.warnings.join()).toMatch(/shares an email address with G009/);
  });
});

it.each([["a@b.co", true], ["first.last+tag@sub.example.in", true], ["a@b", false], ["a b@c.com", false], ["a@@c.com", false], ["a..b@c.com", false], ["@c.com", false], ["a@c..com", false], ["a@-c.com", false], ["<a@c.com>", false]])("isEmail(%s) is %s", (s, want) => { expect(isEmail(s)).toBe(want); });
