const i = process.argv.indexOf("--url");
const url = (i > 0 ? process.argv[i + 1] : "")?.replace(/\/$/, "");
const simulatorOnly = process.argv.includes("--without-mail");
if (!url) { console.error("Usage: npm run smoke -- --url https://your-app.vercel.app"); process.exit(1); }
let failed = 0;
const check = (name: string, ok: boolean, detail = "") => { console.log(`${ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}`); if (!ok) failed++; };
const get = (p: string, o?: RequestInit) => fetch(url + p, { redirect: "manual", signal: AbortSignal.timeout(40_000), ...o });

const health = (await (await get("/api/health")).json()) as { ok: boolean; failing: string[] };
if (simulatorOnly && !health.ok) console.log(`skip health: not switched on yet (${health.failing.join(", ")})`);
else check("health", health.ok, health.failing.length ? `failing: ${health.failing.join(", ")}` : "all checks pass");
const home = await get("/");
const page = await home.text();
check("upload page loads, with the form and the system operational", home.status === 200 && page.includes("Drop the guest list here") && (simulatorOnly || page.includes("Operational")));
check("no page asks for a passcode", !/passcode/i.test(page));
check("template downloads", (await get("/BasilBrass_Input_Template.xlsx")).status === 200);
check("events page loads", (await get("/events")).status === 200);
check("an unknown event is not found", (await get("/events/00000000-0000-4000-8000-000000000000")).status === 404);
check("tick refuses without the secret", (await get("/api/tick", { method: "POST" })).status === 401);
check("upload refuses an empty form", [400, 403, 429, 503].includes((await get("/api/upload", { method: "POST", body: new FormData() })).status));
check("upload refuses another website", (await get("/api/upload", { method: "POST", body: new FormData(), headers: { Origin: "https://elsewhere.example" } })).status === 403);
const sim = (await (await get("/api/simulate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scenario: "client-dinner" }) })).json()) as { finalSubject: string; finalBody: string };
check("simulator gives the exact expected result", sim.finalSubject === "[EV-01] Final headcount" && sim.finalBody === "G001 | ATTENDING | 2\nG002 | ATTENDING | 3\nG003 | DECLINED | 0\nG004 | NO_REPLY | 0\nG005 | WAITLISTED | 0\nG006 | ATTENDING | 1\n\nTOTAL HEADCOUNT | 6\nDIETARY | vegetarian | 1\nDIETARY | jain | 3\nDIETARY | no requirement given | 2");
console.log(failed ? `\n${failed} checks failed.` : simulatorOnly && !health.ok ? "\nPassed, but with the live checks skipped. This is not the full smoke test." : "\nSmoke test passed.");
process.exit(failed ? 1 : 0);
export {};
