import { after, NextResponse } from "next/server";
import { MAX_FILE_BYTES } from "@/domain/constants";
import { handleUpload } from "@/engine/upload";
import { runTick } from "@/engine/tick";
import { callerKey, sameSite, uploadsOpen } from "@/server/access";
import { liveDeps } from "@/server/deps";
import { isTestSender } from "@/mail/resend";
import { mailProvider, MAIL_KEYS, missingEnv, resendConfig } from "@/server/env";

export const runtime = "nodejs";
export const maxDuration = 60;
const fail = (status: number, message: string) => NextResponse.json({ status: "error", message }, { status });

export async function POST(req: Request) {
  if (!sameSite(req)) return fail(403, "Upload from the desk itself.");
  const missing = missingEnv(["DATABASE_URL", ...MAIL_KEYS(), "CRON_SECRET"]);
  if (missing.length) return fail(503, `The desk is not switched on yet. Still needed: ${missing.join(", ")}.`);
  if (!uploadsOpen()) return fail(403, "Uploads are closed. This desk sends from a real domain, so uploads must be opened by its administrator.");
  if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 10_000) return fail(413, "The file is larger than 1 MB.");
  try {
    const deps = liveDeps();
    if (!(await deps.store.rateLimit(callerKey(req, "upload"), 15, 10 * 60_000, deps.clock.now()))) return fail(429, "Too many uploads. Wait ten minutes and try again.");
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) return fail(400, "Choose an .xlsx file first.");
    if (file.size > MAX_FILE_BYTES) return fail(413, "The file is larger than 1 MB.");
    const outcome = await handleUpload(deps, new Uint8Array(await file.arrayBuffer()));
    if (outcome.status === "accepted" && mailProvider() === "resend" && isTestSender(resendConfig().from)) outcome.warnings.push("The desk is using Resend's test sender, which only delivers to the Resend account owner. Other addresses will show as failed until a domain is verified.");
    // The first invites leave now; the scheduler picks up the rest.
    if (outcome.status !== "over_budget") after(async () => { await runTick(liveDeps()).catch((e) => console.error("tick after upload", e instanceof Error ? e.name : e)); });
    return NextResponse.json(outcome);
  } catch (e) {
    console.error("upload failed", e instanceof Error ? e.name : "unknown");
    return fail(500, "Something went wrong on our side. Nothing was sent. Check /api/health and try again.");
  }
}
