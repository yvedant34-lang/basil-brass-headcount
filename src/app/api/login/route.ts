import { NextResponse } from "next/server";
import { callerKey, passcodeOk, startSession } from "@/server/auth";
import { liveStore } from "@/server/deps";
import { missingEnv } from "@/server/env";

export async function POST(req: Request) {
  if (missingEnv(["DATABASE_URL", "UPLOAD_PASSCODE", "CRON_SECRET"]).length) return NextResponse.json({ message: "The desk is not switched on yet." }, { status: 503 });
  if (!(await liveStore().rateLimit(callerKey(req, "login"), 10, 10 * 60_000, new Date()))) return NextResponse.json({ message: "Too many attempts. Wait ten minutes." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { passcode?: unknown };
  if (!passcodeOk(String(body.passcode ?? ""))) return NextResponse.json({ message: "That passcode is not right." }, { status: 401 });
  await startSession();
  return NextResponse.json({ ok: true });
}
