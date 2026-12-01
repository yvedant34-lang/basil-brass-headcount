import { expect, it } from "vitest";
import { GOLDEN } from "../eval/golden";
import { isOptOut } from "@/domain/reply";

it("the golden set has at least 40 different replies", () => { expect(new Set(GOLDEN.map((g) => g.text)).size).toBeGreaterThanOrEqual(40); });
it("the keyword rule never opts out a guest who did not ask for it", () => { for (const g of GOLDEN) if (isOptOut(g.text)) expect(g.outcome, g.text).toBe("opt_out"); });
it("the keyword rule catches every opt out in the set without the model", () => { for (const g of GOLDEN) if (g.outcome === "opt_out") expect(isOptOut(g.text), g.text).toBe(true); });
