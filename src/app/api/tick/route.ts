import { NextResponse } from "next/server";
import { runTick } from "@/engine/tick";
import { cronOk } from "@/server/auth";
import { liveDeps } from "@/server/deps";
import { missingEnv } from "@/server/env";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!cronOk(req)) return NextResponse.json({ message: "unauthorized" }, { status: 401 });
  if (missingEnv(["DATABASE_URL", "GMAIL_USER", "GMAIL_APP_PASSWORD"]).length) return NextResponse.json({ message: "not configured" }, { status: 503 });
  try { return NextResponse.json(await runTick(liveDeps())); } catch (e) {
    console.error("tick failed", e);
    return NextResponse.json({ message: "tick failed" }, { status: 500 });
  }
}
