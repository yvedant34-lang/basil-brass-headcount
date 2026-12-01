import { z } from "zod";
import { MEALS } from "@/domain/types";

/** What the model may return. It can describe a reply and nothing else: no recipient, no action, no free text for an email. */
export const ReplyResultSchema = z.strictObject({
  reply_type: z.enum(["rsvp", "food_details_only", "acknowledgement"]),
  attendance: z.enum(["yes", "no", "unclear"]),
  plus_ones: z.number().int().min(0).max(1000).nullable(),
  plus_ones_clear: z.boolean(),
  dietary: z.array(z.strictObject({
    person: z.enum(["guest", "plus_one"]),
    meal: z.enum(MEALS).nullable(),
    restrictions: z.array(z.string().max(80)).max(10),
    allergies: z.array(z.string().max(80)).max(10),
    words: z.string().max(400),
  })).max(40),
  opt_out: z.boolean(),
  confidence: z.number().min(0).max(1),
  evidence: z.string().max(600),
});
export type ReplyResult = z.infer<typeof ReplyResultSchema>;

/** Plain JSON Schema sent to the provider. Kept to keywords both providers document. */
export const replyJsonSchema = {
  type: "object", additionalProperties: false,
  required: ["reply_type", "attendance", "plus_ones", "plus_ones_clear", "dietary", "opt_out", "confidence", "evidence"],
  properties: {
    reply_type: { type: "string", enum: ["rsvp", "food_details_only", "acknowledgement"] },
    attendance: { type: "string", enum: ["yes", "no", "unclear"] },
    plus_ones: { type: ["integer", "null"], description: "People the guest is bringing. null if not stated." },
    plus_ones_clear: { type: "boolean" },
    dietary: {
      type: "array",
      items: {
        type: "object", additionalProperties: false, required: ["person", "meal", "restrictions", "allergies", "words"],
        properties: {
          person: { type: "string", enum: ["guest", "plus_one"] },
          meal: { anyOf: [{ type: "string", enum: [...MEALS] }, { type: "null" }] },
          restrictions: { type: "array", items: { type: "string" } },
          allergies: { type: "array", items: { type: "string" } },
          words: { type: "string" },
        },
      },
    },
    opt_out: { type: "boolean" },
    confidence: { type: "number", description: "0 to 1" },
    evidence: { type: "string", description: "The exact words that decided attendance" },
  },
} as const;
