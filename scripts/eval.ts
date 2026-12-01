import "./env";
import { writeFileSync } from "node:fs";
import { GOLDEN } from "../eval/golden";
import { buildParty, dietaryLabel } from "../src/domain/dietary";
import { decide } from "../src/domain/reply";
import { ProviderUnavailable } from "../src/llm/classify";
import { makeProviderClassifier } from "../src/llm/providers";

const { LLM_PROVIDER: provider = "", LLM_API_KEY: apiKey = "", LLM_MODEL: model = "" } = process.env;
if (!provider || !apiKey || !model) { console.error("Set LLM_PROVIDER, LLM_API_KEY and LLM_MODEL first (npm run setup)."); process.exit(1); }
const classify = makeProviderClassifier({ provider, apiKey, model });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function read(text: string) {
  for (let tries = 1; ; tries++) {
    try { return (await classify(text)).result; } catch (e) {
      if (!(e instanceof ProviderUnavailable) || tries === 6) throw e;
      await wait(tries * 8_000); // free tier rate limits
    }
  }
}
const same = (a: string[], b: string[]) => [...a].sort().join("|") === [...b].sort().join("|");
let attendance = 0, plus = 0, plusOf = 0, food = 0, foodOf = 0, allergy = 0, allergyOf = 0;
const misses: string[] = [];
for (const g of GOLDEN) {
  const d = decide(await read(g.text), g.text);
  const plusOnes = d.plusOnes ?? 0;
  const { people } = buildParty([], d.outcome === "yes" ? plusOnes : 0, d.food);
  const diet = people.map(dietaryLabel), all = people.flatMap((p) => p.allergies);
  if (d.outcome === g.outcome) attendance++; else misses.push(`outcome  wanted ${g.outcome}, got ${d.outcome} (${d.rule})  "${g.text}"`);
  if (g.plusOnes !== undefined) { plusOf++; if (plusOnes === g.plusOnes) plus++; else misses.push(`plus ones wanted ${g.plusOnes}, got ${plusOnes}  "${g.text}"`); }
  if (g.diet) { foodOf++; if (same(diet, g.diet)) food++; else misses.push(`diet     wanted ${g.diet.join(", ")}, got ${diet.join(", ")}  "${g.text}"`); }
  if (g.allergies) { allergyOf++; if (same(all, g.allergies)) allergy++; else misses.push(`allergy  wanted ${g.allergies.join(", ") || "none"}, got ${all.join(", ") || "none"}  "${g.text}"`); }
}
const pct = (n: number, of: number) => `${n} of ${of} (${((n / of) * 100).toFixed(1)}%)`;
const report = [`Model: ${provider} / ${model}`, `Attendance: ${pct(attendance, GOLDEN.length)}`, `Plus ones: ${pct(plus, plusOf)}`, `Diet: ${pct(food, foodOf)}`, `Allergies: ${pct(allergy, allergyOf)}`, "", misses.length ? "Misses:" : "No misses.", ...misses.map((m) => `- ${m}`)].join("\n");
console.log(report);
writeFileSync("eval/RESULTS.md", `# Reply reading accuracy\n\nRun on ${new Date().toISOString().slice(0, 10)} with \`npm run eval\` against the real model.\n\n\`\`\`\n${report}\n\`\`\`\n`);
process.exit(attendance / GOLDEN.length >= 0.9 ? 0 : 1);
