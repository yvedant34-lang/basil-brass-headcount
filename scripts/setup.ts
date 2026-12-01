/**
 * Asks for the keys with hidden input, checks each one works, then stores them in .env.local, Vercel, GitHub Actions
 * and Supabase Vault. Values go over stdin, never as arguments, and are never printed.
 */
import "./env";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import postgres from "postgres";
import { checkModel } from "../src/llm/providers";
import { checkImap, checkSmtp } from "../src/mail/gmail";
import { checkResendReceiving, checkResendSending } from "../src/mail/resend";

function ask(label: string, hidden = true): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) { console.error("Run this in a terminal."); process.exit(1); }
  stdout.write(label);
  return new Promise((resolve) => {
    let v = "";
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    const on = (chunk: string) => {
      for (const c of chunk) {
        if (c === "\u0003") { stdout.write("\n"); process.exit(1); }
        if (c === "\r" || c === "\n") { stdin.setRawMode(false); stdin.pause(); stdin.off("data", on); stdout.write("\n"); resolve(v.trim()); return; }
        if (c === "\u007f" || c === "\b") { if (v) { v = v.slice(0, -1); stdout.write("\b \b"); } continue; }
        if (c < " ") continue;
        v += c; stdout.write(hidden ? "*" : c);
      }
    };
    stdin.on("data", on);
  });
}
const keep = (key: string) => (process.env[key] ? " (Enter keeps the saved one)" : "");
async function value(key: string, label: string, o: { hidden?: boolean; fallback?: string; valid?: (v: string) => boolean; hint?: string; skippable?: boolean } = {}): Promise<string> {
  for (;;) {
    const v = (await ask(`${label}${process.env[key] ? keep(key) : o.fallback ? ` (Enter for ${o.fallback})` : ""}: `, o.hidden ?? true)) || process.env[key] || o.fallback || "";
    if (!v && o.skippable) return "";
    if (v && (!o.valid || o.valid(v))) return v;
    console.log(`  ${o.hint ?? "This one is needed."}`);
  }
}
const run = (cmd: string, args: string[], input: string) => spawnSync(cmd, args, { input, encoding: "utf8", stdio: ["pipe", "ignore", "pipe"] }).status === 0;

console.log("\nBasil & Brass setup. Typing is hidden where it should be.\n");
const env: Record<string, string> = {};
env.DATABASE_URL = await value("DATABASE_URL", "Postgres connection string");
env.MAIL_PROVIDER = await value("MAIL_PROVIDER", "Mail provider, type resend or gmail", { hidden: false, fallback: "resend", valid: (v) => ["resend", "gmail"].includes(v), hint: "Type resend or gmail." });
if (env.MAIL_PROVIDER === "resend") {
  env.RESEND_API_KEY = await value("RESEND_API_KEY", "Resend API key, with Full access (resend.com/api-keys)", { valid: (v) => v.startsWith("re_"), hint: "It starts with re_" });
  env.RESEND_FROM = await value("RESEND_FROM", "From address (a verified domain, or the test sender, which only reaches your own inbox)", { hidden: false, fallback: "onboarding@resend.dev", valid: (v) => /^[^\s<>]+@[^\s<>]+\.[^\s<>]+$/.test(v), hint: "Just the address, such as rsvp@yourdomain.in" });
  env.RESEND_INBOUND_DOMAIN = (await value("RESEND_INBOUND_DOMAIN", "Resend receiving domain, NOT your own email. In Resend: Emails, Receiving tab, three dots, Receiving address. It ends in .resend.app", { hidden: false, valid: (v) => /^([^\s@]+@)?[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v) && !/@?(gmail|googlemail|yahoo|outlook|hotmail|icloud)\.com$/i.test(v), hint: "Not your own email address. It looks like abc123.resend.app" })).replace(/^.*@/, "");
  env.DAILY_SEND_LIMIT = await value("DAILY_SEND_LIMIT", "Emails a day on your Resend plan, sent plus received", { hidden: false, fallback: "100", valid: (v) => /^[1-9]\d*$/.test(v), hint: "A whole number. The free plan is 100." });
} else {
  env.GMAIL_USER = await value("GMAIL_USER", "Gmail address of the RSVP inbox", { hidden: false, valid: (v) => /^[^@\s+]+@[^@\s]+\.[^@\s]+$/.test(v), hint: "A full address, without a + part." });
  env.GMAIL_APP_PASSWORD = (await value("GMAIL_APP_PASSWORD", "Google App Password (16 letters)", { valid: (v) => v.replace(/\s/g, "").length === 16, hint: "An App Password is 16 letters. Make one at myaccount.google.com/apppasswords" })).replace(/\s/g, "");
  env.DAILY_SEND_LIMIT = process.env.DAILY_SEND_LIMIT || "500";
}
env.LLM_PROVIDER = await value("LLM_PROVIDER", "Model provider, gemini or anthropic", { hidden: false, fallback: "gemini", valid: (v) => ["gemini", "anthropic"].includes(v), hint: "Type gemini or anthropic." });
env.LLM_API_KEY = await value("LLM_API_KEY", "Model API key");
env.LLM_MODEL = await value("LLM_MODEL", "Model id", { hidden: false, fallback: env.LLM_PROVIDER === "gemini" ? "gemini-3.5-flash-lite" : "claude-opus-5-5" });
env.UPLOAD_PASSCODE = await value("UPLOAD_PASSCODE", "Upload passcode the host will type (8 or more characters)", { valid: (v) => v.length >= 8, hint: "At least 8 characters." });
env.APP_BASE_URL = (await value("APP_BASE_URL", "Public address, https://...vercel.app", { hidden: false, valid: (v) => /^https:\/\/[A-Za-z0-9.-]+\/?$/.test(v), hint: "It starts with https:// and has no path." })).replace(/\/$/, "");
env.CRON_SECRET = process.env.CRON_SECRET || randomBytes(32).toString("base64url");
env.APP_TIMEZONE = process.env.APP_TIMEZONE || "Asia/Kolkata";

console.log("\nChecking that each one works:");
let bad = 0;
async function test(name: string, fn: () => Promise<unknown>) {
  try { const note = await fn(); console.log(`  ok    ${name}${typeof note === "string" && note !== "ok" ? ` (${note})` : ""}`); } catch (e) { bad++; const x = e as { code?: string; status?: number; errorName?: string; authenticationFailed?: boolean }; console.log(`  FAIL  ${name} (${x.authenticationFailed ? "login refused" : x.errorName ?? x.code ?? x.status ?? "failed"})`); }
}
const sql = postgres(env.DATABASE_URL, { max: 1, prepare: false, ssl: "require", connect_timeout: 10 });
await test("database", () => sql`select 1 from basil.events limit 1`);
if (env.MAIL_PROVIDER === "resend") {
  const resend = { apiKey: env.RESEND_API_KEY!, from: env.RESEND_FROM!, inboundDomain: env.RESEND_INBOUND_DOMAIN! };
  await test("Resend sending", () => checkResendSending(resend));
  await test("Resend receiving", () => checkResendReceiving(resend));
} else {
  const gmail = { user: env.GMAIL_USER!, appPassword: env.GMAIL_APP_PASSWORD! };
  await test("Gmail sending", () => checkSmtp(gmail));
  await test("Gmail receiving", () => checkImap(gmail));
}
await test(`model ${env.LLM_MODEL}`, () => checkModel({ provider: env.LLM_PROVIDER!, apiKey: env.LLM_API_KEY!, model: env.LLM_MODEL! }));
if (bad) { console.log("\nNothing was stored. Fix the failures above and run npm run setup again.\n"); await sql.end(); process.exit(1); }

for (const k of Object.keys(env)) if (!env[k]) delete env[k];
const other = existsSync(".env.local") ? readFileSync(".env.local", "utf8").split("\n").filter((l) => l.trim() && !Object.keys(env).some((k) => l.startsWith(`${k}=`))) : [];
writeFileSync(".env.local", [...other, ...Object.entries(env).map(([k, v]) => `${k}=${v}`)].join("\n") + "\n", { mode: 0o600 });
chmodSync(".env.local", 0o600);
console.log("\nStored:\n  .env.local (ignored by git, readable only by you)");

const pushed = Object.entries(env).map(([k, v]) => [k, run("vercel", ["env", "add", k, "production", "--force", "--yes", "--sensitive"], v)] as const);
const missed = pushed.filter(([, ok]) => !ok).map(([k]) => k);
console.log(missed.length ? `  Vercel: FAILED for ${missed.join(", ")}` : `  Vercel production (${pushed.length} variables)`);
console.log(run("gh", ["secret", "set", "CRON_SECRET"], env.CRON_SECRET!) && run("gh", ["variable", "set", "APP_BASE_URL"], env.APP_BASE_URL!) ? "  GitHub Actions (backup tick)" : "  GitHub Actions: FAILED");
try { await sql`select basil.configure_tick(${env.APP_BASE_URL! + "/api/tick"}, ${env.CRON_SECRET!})`; console.log("  Supabase Vault (the every-minute tick)"); } catch { console.log("  Supabase Vault: FAILED"); }
await sql.end();
console.log("\nDone. Redeploy so Vercel picks the values up:  vercel deploy --prod\n");
