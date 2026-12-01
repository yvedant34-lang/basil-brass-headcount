import ExcelJS from "exceljs";
import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { VirtualClock } from "@/domain/clock";
import { guestBody, subjectFor } from "@/domain/emails";
import { newGuestDefaults } from "@/engine/shared";
import type { EventRow, GuestRow } from "@/domain/types";
import type { Deps } from "@/engine/deps";
import { MemoryStore } from "@/engine/memoryStore";
import type { Store } from "@/engine/store";
import { runTick } from "@/engine/tick";
import { makeClassifier, ProviderUnavailable } from "@/llm/classify";
import type { ReplyResult } from "@/llm/schema";
import { replyAddress } from "@/mail/address";
import { RECORDED } from "@/sim/fixtures";
import { MemoryMail } from "@/sim/memoryMail";
import { PgStore } from "@/db/pgStore";

export const TEMPLATE = "template/BasilBrass_Input_Template.xlsx";
export const MAILBOX = "rsvp.desk@example.test";
export const HOST = "host@example.com";
export const START = new Date("2026-12-01T10:00:00Z");

export async function pgStore(): Promise<Store> {
  const pg = new PGlite();
  for (const f of readdirSync("drizzle").filter((x) => x.endsWith(".sql")).sort()) await pg.exec(readFileSync(`drizzle/${f}`, "utf8").replaceAll("--> statement-breakpoint", ""));
  return new PgStore(drizzle({ client: pg }));
}

export interface GuestSeed { code: string; vip?: boolean; email?: string; name?: string }
export interface World { store: Store; mail: MemoryMail; clock: VirtualClock; deps: Deps; event: EventRow; reply: (code: string, text: string, extra?: object) => void; tick: (minutes?: number) => Promise<void>; guest: (code: string) => Promise<GuestRow>; sentTo: (code: string) => string[]; model: { down: boolean; calls: number; answers: Record<string, ReplyResult | string> } }

export async function world(seeds: GuestSeed[], o: { capacity?: number; gap?: number; window?: number; store?: Store; limit?: number } = {}): Promise<World> {
  const clock = new VirtualClock(START);
  const mail = new MemoryMail(clock);
  const store = o.store ?? new MemoryStore();
  const model: World["model"] = { down: false, calls: 0, answers: {} };
  const deps: Deps = {
    store, mailer: mail, inbox: mail, clock, mailboxUser: MAILBOX, dailySendLimit: o.limit ?? 10_000, elapsed: () => 0,
    classify: makeClassifier(async (t) => {
      model.calls++;
      if (model.down) throw new ProviderUnavailable("down");
      const a = model.answers[t] ?? RECORDED[t];
      return typeof a === "string" ? a : JSON.stringify(a ?? null);
    }),
  };
  const event = await store.createEvent({ code: "EV-01", name: "Client Dinner", capacity: o.capacity ?? 50, hostEmail: HOST, gapMinutes: o.gap ?? 20, windowMinutes: o.window ?? 90, status: "running", fileHash: "x", createdAt: START },
    seeds.map((s, position) => ({ code: s.code, position, name: s.name ?? `Guest ${s.code}`, email: s.email ?? `${s.code.toLowerCase()}@example.com`, vip: !!s.vip, token: `tok${position}` })),
    (ev, gs) => gs.map((g) => ({ eventId: ev.id, guestId: g.id, kind: "invite", recipient: g.email, subject: subjectFor("invite", ev), body: guestBody("invite", ev, g) })));
  const emailOf = (code: string) => seeds.find((s) => s.code === code)!.email ?? `${code.toLowerCase()}@example.com`;
  const w: World = {
    store, mail, clock, deps, event, model,
    reply: (code, text, extra = {}) => { mail.deliver({ from: emailOf(code), text, recipients: [replyAddress(MAILBOX, `tok${seeds.findIndex((s) => s.code === code)}`)], ...extra }); },
    tick: async (minutes = 0) => { if (!minutes) await runTick(deps); for (let i = 0; i < minutes; i++) { clock.advanceMinutes(1); await runTick(deps); } },
    guest: async (code) => (await store.guests(event.id)).find((g) => g.code === code)!,
    sentTo: (code) => mail.sent.filter((m) => m.to === emailOf(code)).map((m) => m.subject),
  };
  return w;
}

export const guestRow = (o: Partial<GuestRow> = {}): GuestRow => ({ ...newGuestDefaults(), id: "g1", eventId: "e1", code: "G001", position: 0, name: "Neha", email: "neha@example.com", vip: false, token: "t", ...o });
export const eventRow = (o: Partial<EventRow> = {}): EventRow => ({ id: "e1", code: "EV-01", name: "Client Dinner", capacity: 10, hostEmail: HOST, gapMinutes: 20, windowMinutes: 90, t0: START, closeAt: new Date(START.getTime() + 90 * 60_000), status: "running", fileHash: "x", createdAt: START, closedAt: null, archivedAt: null, holdReason: null, ...o });
export const party = (n: number): GuestRow["people"] => Array.from({ length: n }, (_, i) => ({ role: i ? "plus_one" : "guest", meal: null, restrictions: [], allergies: [], words: "" }));

type Cell = string | number | boolean | null | object;
export async function xlsx(o: { guests?: Cell[][] | null; event?: Cell[][] | null; guestHeaders?: string[]; eventHeaders?: string[]; names?: [string, string] } = {}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const [gn, en] = o.names ?? ["Guests", "Event"];
  if (o.guests !== null) { const ws = wb.addWorksheet(gn); ws.addRow(o.guestHeaders ?? ["guest_id", "name", "email", "vip"]); for (const r of o.guests ?? [["G001", "Neha Joshi", "neha@example.com", "Yes"], ["G002", "Rohan Shah", "rohan@example.com", "No"]]) ws.addRow(r); }
  if (o.event !== null) { const ws = wb.addWorksheet(en); ws.addRow(o.eventHeaders ?? ["event_id", "event_name", "venue_capacity", "host_email", "reminder_gap_minutes", "rsvp_window_minutes"]); for (const r of o.event ?? [["EV-01", "Annual Client Dinner", 60, "host@example.com", 15, 45]]) ws.addRow(r); }
  if (!wb.worksheets.length) wb.addWorksheet("Other");
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
export const uploadDeps = (store: Store = new MemoryStore(), limit = 500) => ({ store, clock: new VirtualClock(START), mailboxUser: MAILBOX, dailySendLimit: limit });
