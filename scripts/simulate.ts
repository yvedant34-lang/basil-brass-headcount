import { SCENARIOS } from "../src/sim/scenarios";
import { simulate } from "../src/sim/simulate";

const id = process.argv[2];
const chosen = id ? SCENARIOS.filter((s) => s.id === id) : SCENARIOS;
if (!chosen.length) { console.error(`Unknown scenario. Use one of: ${SCENARIOS.map((s) => s.id).join(", ")}`); process.exit(1); }
for (const s of chosen) {
  const r = await simulate(s);
  console.log(`\n=== ${s.title} (${s.id})\n${s.summary}\n`);
  for (const e of r.entries) if (e.direction !== "state") console.log(`${String(e.minute).padStart(3)} min  ${e.direction === "out" ? "SEND" : "RECV"}  ${e.to.padEnd(18)}  ${e.title}${e.direction === "in" ? `  "${e.body}"` : ""}`);
  console.log(`\nSubject: ${r.finalSubject}\n\n${r.finalBody}\n`);
  if (r.allergies.length) console.log("Allergies (dashboard and CSV only):", r.allergies.map(([a, n]) => `${a} x${n}`).join(", "));
}
