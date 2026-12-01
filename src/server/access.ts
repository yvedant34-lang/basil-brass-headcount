import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { isTestSender } from "@/mail/resend";
import { env, mailProvider, resendConfig } from "./env";

const sha = (s: string) => createHash("sha256").update(s).digest();
const safeEqual = (a: string, b: string) => a.length > 0 && b.length > 0 && timingSafeEqual(sha(a), sha(b));

/** Only the test sender is in use, so the desk can reach one inbox and holds no one else's data. */
export const testMode = () => mailProvider() === "resend" && (!env("RESEND_FROM") || isTestSender(resendConfig().from));

/** With a real sending domain the desk can email anyone, so opening uploads to the public has to be a deliberate choice. */
export const uploadsOpen = () => testMode() || process.env.PUBLIC_UPLOADS?.trim() === "yes";

/** The list of every event is public in test mode only. Otherwise an event is reached by its own unguessable link. */
export const listOpen = () => testMode();

export function cronOk(req: Request): boolean {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return env("CRON_SECRET").length >= 16 && safeEqual(given, env("CRON_SECRET"));
}
/** Refuses a form posted from another website. */
export function sameSite(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try { return new URL(origin).host === req.headers.get("host"); } catch { return false; }
}
/** Vercel sets x-real-ip. Hashed, because a rate limiter does not need to keep addresses. */
export const callerKey = (req: Request, what: string) => `${what}:${sha(req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").toString("hex").slice(0, 24)}`;
export const isEventId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
