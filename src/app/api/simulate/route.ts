import { NextResponse } from "next/server";
import { SCENARIOS } from "@/sim/scenarios";
import { simulate } from "@/sim/simulate";

/** Public and harmless: fixed scenarios, in memory, no mail, no model, no database. */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { scenario?: unknown };
  const scenario = SCENARIOS.find((s) => s.id === body.scenario);
  if (!scenario) return NextResponse.json({ message: "unknown scenario" }, { status: 400 });
  return NextResponse.json(await simulate(scenario));
}
