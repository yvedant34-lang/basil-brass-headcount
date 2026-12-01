import { MAX_PLUS_ONES, MIN_CONFIDENCE } from "./constants";
import { buildParty, mentionsAllergy, type FoodEntry } from "./dietary";
import type { GuestRow } from "./types";
import type { ReplyResult } from "@/llm/schema";

/** Plain phrases that always win, whatever the model says. */
const OPT_OUT = [
  /\bunsubscribe\b/i,
  /\b(stop|quit|cease)\b[^.!?\n]{0,20}\b(e-?mail(s|ing)?|mail(s|ing)?|messag(es?|ing)|contact(ing)?|spam(ming)?|bother(ing)?)\b/i,
  /\b(do not|don'?t|dont|never)\b(?!\s+(forget|hesitate|need|worry))[^.!?\n]{0,12}\b(e-?mail|mail|contact|message|write to|spam|bother)\b[^.!?\n]{0,12}\b(me|us|again|anymore|any more)\b/i,
  /\b(remove|take|delete)\b[^.!?\n]{0,8}\b(me|my (name|e-?mail|address|id))\b[^.!?\n]{0,20}\b(from|off)\b[^.!?\n]{0,12}\b(list|mailing|e-?mails?|mails?|database|this)\b/i,
  /\bremove me\b(?=\s*([.!,?]|$|please|from (the |your |this |all )?(list|mailing|guest|e-?mail|mail|invite)))/im,
  /\bleave (me|us) alone\b/i,
  /\bopt(ing)? out\b(?! of (the )?(dinner|meal|food|dessert|non|meat|starter))/i,
  /\b(e-?mail|mail|message|msg)s?\b[^.!?\n]{0,12}\b(mat|nako|naka|band)\b/i,
  /\b(mat|naka|nako)\b[^.!?\n]{0,10}\b(bhejo|bhejna|bhejiye|pathvu|pathau|pathavu)\b/i,
  /pareshan mat|tras deu na|tras dyu na|ईमेल मत|मेल मत|मत भेज|मेल पाठवू नका|ईमेल पाठवू नका|पाठवू नका/i,
];
export const isOptOut = (text: string) => OPT_OUT.some((re) => re.test(text));

export type Outcome = "yes" | "no" | "unclear" | "opt_out" | "food_details" | "acknowledgement";
export interface Decision { outcome: Outcome; rule: string; plusOnes: number | null; food: FoodEntry[]; evidence: string }

/** Deterministic rules around the model. The order is the order of precedence. */
export function decide(result: ReplyResult | null, text: string): Decision {
  const base = { plusOnes: result?.plus_ones ?? null, food: result?.dietary ?? [], evidence: result?.evidence ?? "" };
  const as = (outcome: Outcome, rule: string): Decision => ({ ...base, outcome, rule });
  if (isOptOut(text)) return as("opt_out", "opt-out phrase in the reply");
  if (!text.trim()) return as("unclear", "reply is empty after removing quoted text");
  if (!result) return as("unclear", "model output failed the schema twice");
  if (result.opt_out) return as("opt_out", "model read a request to be left alone");
  if (result.reply_type === "acknowledgement") return as("acknowledgement", "a courtesy with no RSVP in it");
  if (result.reply_type === "food_details_only") return as("food_details", "food details only");
  if (result.confidence < MIN_CONFIDENCE) return as("unclear", `confidence ${result.confidence} is below ${MIN_CONFIDENCE}`);
  if (result.attendance === "unclear") return as("unclear", "attendance is unclear");
  if (result.attendance === "no") return as("no", "clear no");
  if (!result.plus_ones_clear) return as("unclear", "coming, but the number of people is not clear");
  if ((result.plus_ones ?? 0) > MAX_PLUS_ONES) return as("unclear", `a party of more than ${MAX_PLUS_ONES} is not accepted without a check`);
  return as("yes", "clear yes");
}

export interface ReplyEffect { patch: Partial<GuestRow>; clarify: boolean; change: string; reason: string }

/** The guest state machine for a reply that arrived while the window was open. */
export function applyReply(guest: GuestRow, d: Decision, text: string, receivedAt: Date): ReplyEffect {
  const seen = { lastReplyAt: receivedAt };
  const effect = (patch: Partial<GuestRow>, change: string, clarify = false, reason = d.rule): ReplyEffect =>
    ({ patch: { ...seen, ...patch }, clarify, change, reason: d.evidence ? `${reason}: "${d.evidence}"` : reason });

  if (guest.optedOut || guest.status === "OPTED_OUT") return effect({}, "no change", false, "guest opted out earlier, which is permanent");
  if (d.outcome === "opt_out") return effect({ status: "OPTED_OUT", optedOut: true, attendingSince: null, people: [] }, `${guest.status} -> OPTED_OUT`);
  if (d.outcome === "no") return effect({ status: "DECLINED", attendingSince: null, people: [] }, `${guest.status} -> DECLINED`);

  if (d.outcome === "yes") {
    const was = guest.status === "ATTENDING";
    const plusOnes = d.plusOnes ?? (was ? guest.people.length - 1 : 0);
    const { people, overflow } = buildParty(guest.people, plusOnes, d.food);
    const reviewNote = reviewFor(guest, people, text, overflow);
    return effect({ status: "ATTENDING", attendingSince: was ? guest.attendingSince : receivedAt, people, reviewNote },
      `${guest.status} -> ATTENDING (party of ${people.length})`);
  }

  const addsNothing = d.outcome === "food_details" || d.outcome === "acknowledgement";
  if (guest.status === "ATTENDING" && addsNothing) {
    const { people, overflow } = buildParty(guest.people, guest.people.length - 1, d.food);
    return effect({ people, reviewNote: reviewFor(guest, people, text, overflow) }, d.outcome === "food_details" ? "food details updated" : "no change");
  }
  if (guest.status === "DECLINED") return effect({}, "no change", false, "guest declined earlier and this reply is not a clear yes, so they are not emailed");
  // Food kept from an unclear reply is not lost if they confirm later.
  const { people } = buildParty(guest.people, Math.max(0, guest.people.length - 1), d.food);
  return effect({ status: "UNCLEAR", attendingSince: null, people, reviewNote: reviewFor(guest, people, text, false) },
    `${guest.status} -> UNCLEAR`, !guest.clarificationSent);
}

function reviewFor(guest: GuestRow, people: GuestRow["people"], text: string, overflow: boolean): string | null {
  if (mentionsAllergy(text) && !people.some((p) => p.allergies.length)) return "The reply mentions an allergy but none was recorded. Read the reply.";
  if (overflow) return "Food was given for more people than the party size. Read the reply.";
  return guest.reviewNote;
}
