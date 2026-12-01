import { expect, it } from "vitest";
import { SCENARIOS } from "@/sim/scenarios";
import { simulate } from "@/sim/simulate";
import { RECORDED } from "@/sim/fixtures";
import { ReplyResultSchema } from "@/llm/schema";

it.each(SCENARIOS.map((s) => [s.id, s] as const))("scenario %s closes within capacity and reports once", async (_id, s) => {
  const r = await simulate(s);
  expect(r.seatsUsed).toBeLessThanOrEqual(r.capacity);
  expect(r.entries.filter((e) => e.title === `[${s.event.code}] Final headcount`)).toHaveLength(1);
  expect(r.finalBody.split("\n")).toContain(`TOTAL HEADCOUNT | ${r.seatsUsed}`);
  for (const x of s.replies) if (!x.auto && !x.bounce) expect(RECORDED[x.text], x.text).toBeDefined();
});
it("every recorded reading is valid model output", () => { for (const r of Object.values(RECORDED)) expect(ReplyResultSchema.safeParse(r).success).toBe(true); });
it("the simulator cannot reach real mail", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  for (const f of readdirSync("src/sim")) expect(readFileSync(`src/sim/${f}`, "utf8")).not.toMatch(/nodemailer|imapflow|mail\/gmail/);
});
