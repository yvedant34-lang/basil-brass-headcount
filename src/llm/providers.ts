import Anthropic from "@anthropic-ai/sdk";
import { ApiError, GoogleGenAI } from "@google/genai";
import { makeClassifier, ProviderUnavailable, type Classifier, type ModelCall } from "./classify";
import { SYSTEM_PROMPT, userPrompt } from "./prompt";
import { replyJsonSchema } from "./schema";

const TIMEOUT_MS = 12_000;
export interface LlmConfig { provider: string; apiKey: string; model: string }

const reason = (e: unknown) => (e instanceof ApiError || e instanceof Anthropic.APIError ? `HTTP ${e.status ?? "none"}` : e instanceof Error ? e.name : "unknown error");

function geminiCall({ apiKey, model }: LlmConfig): ModelCall {
  const ai = new GoogleGenAI({ apiKey });
  return async (reply) => {
    let text: string | undefined;
    try {
      const res = await ai.models.generateContent({
        model, contents: userPrompt(reply),
        config: {
          systemInstruction: SYSTEM_PROMPT, responseMimeType: "application/json", responseJsonSchema: replyJsonSchema,
          abortSignal: AbortSignal.timeout(TIMEOUT_MS),
        },
      });
      text = res.text;
    } catch (e) { throw new ProviderUnavailable(`gemini: ${reason(e)}`); }
    return text ?? "";
  };
}

function anthropicCall({ apiKey, model }: LlmConfig): ModelCall {
  const client = new Anthropic({ apiKey, timeout: TIMEOUT_MS, maxRetries: 0 });
  return async (reply) => {
    try {
      const res = await client.messages.create({
        model, max_tokens: 4000, system: SYSTEM_PROMPT,
        output_config: { format: { type: "json_schema", schema: replyJsonSchema as unknown as Record<string, unknown> } },
        messages: [{ role: "user", content: userPrompt(reply) }],
      });
      return res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    } catch (e) { throw new ProviderUnavailable(`anthropic: ${reason(e)}`); }
  };
}

const calls: Record<string, (c: LlmConfig) => ModelCall> = { gemini: geminiCall, anthropic: anthropicCall };
export function makeProviderClassifier(config: LlmConfig): Classifier {
  const make = calls[config.provider];
  if (!make) throw new Error(`LLM_PROVIDER must be one of ${Object.keys(calls).join(", ")}`);
  return makeClassifier(make(config));
}

/** Key and model check that does not spend tokens on a generation. */
export async function checkModel(c: LlmConfig): Promise<void> {
  if (c.provider === "gemini") await new GoogleGenAI({ apiKey: c.apiKey }).models.get({ model: c.model });
  else if (c.provider === "anthropic") await new Anthropic({ apiKey: c.apiKey, timeout: TIMEOUT_MS, maxRetries: 0 }).models.retrieve(c.model);
  else throw new Error("LLM_PROVIDER is not set to a supported provider");
}
