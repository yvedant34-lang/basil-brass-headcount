import { NextResponse } from "next/server";
import { buildParty, dietaryLabel } from "@/domain/dietary";
import { decide } from "@/domain/reply";
import { ProviderUnavailable } from "@/llm/classify";
import { makeProviderClassifier } from "@/llm/providers";
import { stripReply } from "@/mail/strip";
import { callerKey, hasSession } from "@/server/auth";
import { liveStore } from "@/server/deps";
import { llmConfig, missingEnv } from "@/server/env";

export const maxDuration = 30;

/** The reply lab: reads one pasted reply with the real model. Saves nothing and sends nothing. */
export async function POST(req: Request) {
  if (!(await hasSession())) return NextResponse.json({ message: "Enter the passcode first." }, { status: 401 });
  if (missingEnv(["LLM_PROVIDER", "LLM_API_KEY", "LLM_MODEL"]).length) return NextResponse.json({ message: "The reply reader has no API key yet." }, { status: 503 });
  if (!(await liveStore().rateLimit(callerKey(req, "lab"), 30, 10 * 60_000, new Date()))) return NextResponse.json({ message: "Too many tries. Wait ten minutes." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { text?: unknown };
  const text = stripReply(String(body.text ?? "").slice(0, 4000));
  if (!text) return NextResponse.json({ message: "Type a reply first." }, { status: 400 });
  try {
    const { result } = await makeProviderClassifier(llmConfig())(text);
    const d = decide(result, text);
    const { people } = buildParty([], d.outcome === "yes" ? d.plusOnes ?? 0 : 0, d.food);
    return NextResponse.json({ read: text, outcome: d.outcome, rule: d.rule, evidence: d.evidence, confidence: result?.confidence ?? null, party: d.outcome === "yes" ? people.length : 0, food: people.map((p) => ({ diet: dietaryLabel(p), allergies: p.allergies })) });
  } catch (e) {
    if (e instanceof ProviderUnavailable) return NextResponse.json({ message: `The model is not available (${e.message}). In a live event this reply would wait, and the guest would not be emailed.` }, { status: 503 });
    throw e;
  }
}
