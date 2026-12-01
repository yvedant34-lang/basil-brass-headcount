import { ReplyResultSchema, type ReplyResult } from "./schema";

/** The provider could not be reached or refused for capacity reasons. The reply stays queued. Never treated as unclear. */
export class ProviderUnavailable extends Error {}

/** One call to a model. Returns raw text. Throws ProviderUnavailable for anything that is not the model's own answer. */
export type ModelCall = (reply: string) => Promise<string>;
export interface Classified { result: ReplyResult | null; raw: string; attempts: number }
export type Classifier = (reply: string) => Promise<Classified>;

function parse(raw: string): ReplyResult | null {
  try {
    const parsed = ReplyResultSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

/** Schema failure: one retry, then null, which the rules read as unclear. */
export function makeClassifier(call: ModelCall): Classifier {
  return async (reply) => {
    let raw = "";
    for (let attempts = 1; attempts <= 2; attempts++) {
      raw = await call(reply);
      const result = parse(raw);
      if (result) return { result, raw, attempts };
    }
    return { result: null, raw, attempts: 2 };
  };
}
