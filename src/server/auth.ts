import "server-only";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { env, missingEnv } from "./env";

const COOKIE = "bb_session";
const HOURS = 12;
const sha = (s: string) => createHash("sha256").update(s).digest();
export const safeEqual = (a: string, b: string) => a.length > 0 && b.length > 0 && timingSafeEqual(sha(a), sha(b));

/** Derived, so changing either secret signs everyone out. */
const sign = (v: string) => createHmac("sha256", `${env("CRON_SECRET")}:session:${env("UPLOAD_PASSCODE")}`).update(v).digest("base64url");
const configured = () => missingEnv(["CRON_SECRET", "UPLOAD_PASSCODE"]).length === 0;

export const passcodeOk = (given: string) => configured() && safeEqual(given.trim(), env("UPLOAD_PASSCODE"));

export async function startSession(): Promise<void> {
  const exp = String(Date.now() + HOURS * 3_600_000);
  (await cookies()).set(COOKIE, `${exp}.${sign(exp)}`, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: HOURS * 3600 });
}
export async function endSession(): Promise<void> { (await cookies()).delete(COOKIE); }
export async function hasSession(): Promise<boolean> {
  if (!configured()) return false;
  const [exp = "", mac = ""] = ((await cookies()).get(COOKIE)?.value ?? "").split(".");
  return Number(exp) > Date.now() && safeEqual(mac, sign(exp));
}
export function cronOk(req: Request): boolean {
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  return env("CRON_SECRET").length >= 16 && safeEqual(given, env("CRON_SECRET"));
}
/** Vercel sets x-real-ip. Hashed, because a rate limiter does not need to keep addresses. */
export const callerKey = (req: Request, what: string) => `${what}:${sha(req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0] ?? "local").toString("hex").slice(0, 24)}`;
