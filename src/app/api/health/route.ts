import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { checkModel } from "@/llm/providers";
import { checkImap, checkSmtp } from "@/mail/gmail";
import { liveStore } from "@/server/deps";
import { checkResendReceiving, checkResendSending } from "@/mail/resend";
import { uploadsOpen } from "@/server/access";
import { env, gmailConfig, llmConfig, mailProvider, MAIL_KEYS, missingEnv, resendConfig, type EnvKey } from "@/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

type Check = { ok: boolean; detail: string };
let cached: { at: number; body: object; ok: boolean } | null = null;

async function check(keys: EnvKey[], fn: () => Promise<unknown>): Promise<Check> {
  const missing = missingEnv(keys);
  if (missing.length) return { ok: false, detail: `not configured: ${missing.join(", ")}` };
  try {
    const note = await Promise.race([fn(), new Promise((_, r) => setTimeout(() => r(new Error("timed out")), 12_000))]);
    return { ok: true, detail: typeof note === "string" ? note : "ok" };
  } catch (e) {
    // Provider messages can echo credentials, so only the kind of failure is shown.
    const x = e as { code?: string; status?: number; errorName?: string; authenticationFailed?: boolean; message?: string };
    return { ok: false, detail: x.authenticationFailed ? "login refused" : String(x.errorName ?? x.code ?? x.status ?? (x.message === "timed out" ? "timed out" : "failed")) };
  }
}
async function scheduler(): Promise<Check> {
  if (missingEnv(["DATABASE_URL"]).length) return { ok: false, detail: "no database" };
  const last = await liveStore().getState("last_tick").catch(() => null);
  if (!last) return { ok: false, detail: "has never run" };
  const age = Math.round((Date.now() - last.getTime()) / 1000);
  return { ok: age < 300, detail: `last ran ${age} s ago` };
}

export async function GET() {
  // Cached so that this public page cannot be used to hammer the mail login.
  if (!cached || Date.now() - cached.at > 30_000) {
    const gmail = mailProvider() === "gmail";
    const [database, send, receive, llm, sched, host] = await Promise.all([
      check(["DATABASE_URL"], () => getDb(env("DATABASE_URL")).db.execute(sql`select 1`)),
      check(MAIL_KEYS(), () => (gmail ? checkSmtp(gmailConfig()) : checkResendSending(resendConfig()))),
      check(MAIL_KEYS(), () => (gmail ? checkImap(gmailConfig()) : checkResendReceiving(resendConfig()))),
      check(["LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL"], () => checkModel(llmConfig())),
      scheduler(),
      check(["CRON_SECRET"], async () => (uploadsOpen() ? "uploads open" : "uploads closed")),
    ]);
    const checks = { database, mail_send: send, mail_receive: receive, llm, scheduler: sched, access: host };
    const failing = Object.entries(checks).filter(([, c]) => !c.ok).map(([k]) => k);
    cached = { at: Date.now(), ok: failing.length === 0, body: { ok: failing.length === 0, failing, checks } };
  }
  return NextResponse.json(cached.body, { status: cached.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
