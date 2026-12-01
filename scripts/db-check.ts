/** Proves the database login works and that two callers racing cannot both win. Cleans up after itself. */
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { computeClose } from "../src/engine/close";
import { PgStore } from "../src/db/pgStore";

const url = process.env.DATABASE_URL ?? readFileSync(".env.local", "utf8").match(/^DATABASE_URL=(.+)$/m)?.[1];
if (!url) throw new Error("DATABASE_URL is not set");
const open = () => postgres(url, { max: 4, prepare: false, max_pipeline: 1, ssl: "require" });
const clients = [open(), open(), open()];
const stores = clients.map((c) => new PgStore(drizzle({ client: c })));
const now = new Date();
// Hold the tick lease, so a live desk cannot pick up this test event and try to email it.
const LEASE = 90_000;
const held = await stores[0]!.withLease("tick", LEASE, now, async () => { await check(); return true; });
if (!held) { console.error("The desk is ticking right now. Try again in a minute."); process.exitCode = 1; }
await Promise.all(clients.map((c) => c.end()));

async function check() {
const base = { name: "db check", capacity: 5, hostEmail: "host@example.com", gapMinutes: 5, windowMinutes: 10, status: "running" as const, fileHash: "dbcheck", createdAt: now };
const code = `DBCHECK-${Date.now()}`;
const ok = (name: string, pass: boolean) => { console.log(`${pass ? "ok  " : "FAIL"} ${name}`); if (!pass) process.exitCode = 1; };

const made = await Promise.allSettled(stores.map((s) => s.createEvent({ ...base, code }, [{ code: "G1", position: 0, name: "A", email: "a@example.com", vip: true, token: `${code}-${Math.random()}` }], (e, g) => g.map((x) => ({ eventId: e.id, guestId: x.id, kind: "invite" as const, recipient: x.email, subject: "x", body: "x" })))));
const won = made.filter((m) => m.status === "fulfilled");
ok("three uploads of one event ID at once: exactly one is accepted", won.length === 1);
const event = (won[0] as PromiseFulfilledResult<Awaited<ReturnType<PgStore["createEvent"]>>>).value;
try {
  const claims = await Promise.all(stores.map((s) => s.claim(5, now, now)));
  ok("three senders at once: each email is claimed by exactly one", claims.flat().filter((m) => m.eventId === event.id).length === 1);
  const closes = await Promise.all(stores.map((s) => s.closeEvent(event.id, now, (e, g) => computeClose(e, g, now))));
  ok("three closes at once: exactly one closes the window", closes.filter(Boolean).length === 1);
  const leases = await Promise.all(stores.map((s) => s.withLease(code, 30_000, now, () => new Promise((r) => setTimeout(() => r(true), 800)))));
  ok("three ticks at once: exactly one runs", leases.filter(Boolean).length === 1);
  const denied = await clients[0]!`create table basil.should_not_exist (id int)`.then(() => false, () => true);
  const busy = Promise.all(Array.from({ length: 30 }, async () => { for (let i = 0; i < 3; i++) { await stores[0]!.guests(event.id); await stores[0]!.pendingReplies(); await clients[0]!.begin(async (t) => { await t`select 1`; await t`select 2`; }); } }));
  ok("thirty callers on one connection pool: none of them hangs", await Promise.race([busy.then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 25_000))]));
  ok("the app login cannot change the schema", denied);
} finally {
  await clients[0]!`delete from basil.events where id = ${event.id}`;
}
}
