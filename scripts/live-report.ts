/** Read only. Waits for a live event to close, then prints every email with addresses masked. */
import "./env";
import postgres from "postgres";

const wanted = process.argv[2];
const sql = postgres(process.env.DATABASE_URL!, { max: 1, prepare: false, max_pipeline: 1, ssl: "require" });
const mask = (s: string) => s.replace(/[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+)/g, "***@$1");
const started = Date.now();
for (;;) {
  const [e] = wanted ? await sql`select * from basil.events where code = ${wanted} order by created_at desc limit 1` : await sql`select * from basil.events where status <> 'rejected' order by created_at desc limit 1`;
  if (e && e.status === "closed") {
    const rel = (d: Date | null) => (d && e.t0 ? `${((d.getTime() - e.t0.getTime()) / 60000).toFixed(2)} min` : "-");
    console.log(`Event ${e.code}, gap ${e.gap_minutes}, window ${e.window_minutes}, t0 ${e.t0.toISOString()}, closed ${rel(e.closed_at)}, hold ${e.hold_reason ?? "none"}\n`);
    const rows = await sql`select m.*, g.code as guest from basil.messages m left join basil.guests g on g.id = m.guest_id where m.event_id = ${e.id} order by coalesce(m.sent_at, m.created_at)`;
    for (const m of rows) console.log(`${rel(m.sent_at ?? m.created_at).padStart(9)}  ${m.direction === "out" ? "SENT" : "RECV"}  ${(m.guest ?? "host").padEnd(5)} ${m.kind.padEnd(15)} ${m.state.padEnd(9)} ${mask(m.subject)}${m.error ? `  (${mask(m.error)})` : ""}`);
    console.log("\nReadings");
    for (const c of await sql`select c.*, g.code as guest from basil.classifications c join basil.guests g on g.id = c.guest_id where c.event_id = ${e.id} order by c.at`) console.log(`  ${c.guest}  "${mask(c.stripped_text)}"  ${c.rule}  ${c.confidence ?? ""}`);
    for (const m of rows.filter((r) => ["escalation", "final_headcount"].includes(r.kind))) console.log(`\nSubject: ${m.subject}\n\n${mask(m.body)}`);
    break;
  }
  if (Date.now() - started > 75 * 60_000) { console.log(e ? `Still ${e.status}` : "No event was uploaded in 75 minutes"); break; }
  await new Promise((r) => setTimeout(r, 15_000));
}
await sql.end();
