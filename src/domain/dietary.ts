import { MEALS, type Meal, type Person } from "./types";
import { NO_REQUIREMENT } from "./constants";

/** Labels end up in an email the host forwards, so nothing but plain words may survive. */
export function cleanLabel(raw: string): string {
  return raw.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{M}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim().slice(0, 40);
}

const MEAL_ALIASES: Record<string, Meal> = {
  veg: "vegetarian", vegetarian: "vegetarian", "pure veg": "vegetarian", "strict vegetarian": "vegetarian", "pure vegetarian": "vegetarian",
  shakahari: "vegetarian", "lacto vegetarian": "vegetarian",
  "non veg": "non vegetarian", nonveg: "non vegetarian", "non vegetarian": "non vegetarian", mansahari: "non vegetarian",
  both: "both", "veg and non veg": "both", "anything": "both", jain: "jain", "jain food": "jain",
  vegan: "vegan", eggetarian: "eggetarian", eggitarian: "eggetarian", "ovo vegetarian": "eggetarian",
};
export function normaliseMeal(raw: string | null | undefined): Meal | null {
  return raw ? MEAL_ALIASES[cleanLabel(raw)] ?? null : null;
}

const ALLERGY_STEMS: [RegExp, string][] = [
  [/peanut|groundnut|shengdana|moongfali|mungfali/, "peanut allergy"],
  [/\b(tree )?nuts?\b|cashew|almond|walnut|pista|hazelnut/, "nut allergy"],
  [/shellfish|prawn|shrimp|crab|lobster/, "shellfish allergy"],
  [/seafood|\bfish\b/, "fish allergy"],
  [/lactose/, "lactose intolerance"],
  [/dairy|\bmilk\b/, "dairy allergy"],
  [/celiac|coeliac/, "coeliac disease"],
  [/gluten|wheat/, "gluten allergy"],
  [/\begg/, "egg allergy"],
  [/\bsoy/, "soy allergy"],
  [/sesame|\btil\b/, "sesame allergy"],
  [/mustard/, "mustard allergy"],
  [/mushroom/, "mushroom allergy"],
];
export function normaliseAllergy(raw: string): string | null {
  const label = cleanLabel(raw);
  if (!label || /^(none|no|nil|na|n a|nothing|no allerg\w*)$/.test(label)) return null;
  return ALLERGY_STEMS.find(([re]) => re.test(label))?.[1] ?? (/allerg|intoleran/.test(label) ? label : `${label} allergy`);
}

const RESTRICTION_ALIASES: [RegExp, string][] = [
  [/gluten/, "gluten free"], [/lactose|dairy|milk/, "dairy free"], [/halal/, "halal"], [/kosher/, "kosher"],
  [/onion|garlic|kanda|lasun|lehsun/, "no onion or garlic"], [/sugar|diabet/, "low sugar"], [/low salt|sodium/, "low salt"], [/nuts?\b/, "nut free"],
];
export function normaliseRestriction(raw: string): string | null {
  const label = cleanLabel(raw);
  if (!label || /^(none|no|nil|na|n a|nothing)$/.test(label) || normaliseMeal(label)) return null;
  return RESTRICTION_ALIASES.find(([re]) => re.test(label))?.[1] ?? label;
}

export interface FoodEntry { person: "guest" | "plus_one"; meal: string | null; restrictions: string[]; allergies: string[]; words: string }

const blank = (role: Person["role"]): Person => ({ role, meal: null, restrictions: [], allergies: [], words: "" });
const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))];
const isBlank = (p: Person) => !p.meal && !p.restrictions.length && !p.allergies.length && !p.words;

function merge(into: Person, e: FoodEntry): Person {
  const meal = normaliseMeal(e.meal);
  return {
    ...into,
    meal: meal ?? into.meal,
    restrictions: uniq([...into.restrictions, ...e.restrictions.map(normaliseRestriction)]),
    allergies: uniq([...into.allergies, ...e.allergies.map(normaliseAllergy)]),
    words: uniq([into.words, e.words.trim().slice(0, 300)]).join(" / ").slice(0, 600),
  };
}

/** Build the party, one Person per seat. Later food details add to earlier ones; a new meal replaces the old one. Allergies are never dropped: anything that fits no seat joins the last one. */
export function buildParty(previous: readonly Person[], plusOnes: number, entries: readonly FoodEntry[]): { people: Person[]; overflow: boolean } {
  const people: Person[] = Array.from({ length: plusOnes + 1 }, (_, i) => {
    const role = i === 0 ? "guest" : "plus_one";
    return previous[i] ? { ...previous[i], role } : blank(role);
  });
  let overflow = false;
  let next = 1;
  for (const e of entries) {
    if (e.person === "guest") { people[0] = merge(people[0]!, e); continue; }
    const at = next < people.length ? next : people.length - 1;
    if (next >= people.length) overflow = true;
    people[at] = merge(people[at]!, e);
    next++;
  }
  return { people, overflow };
}

/** One label per seated person, so the DIETARY lines always add up to the total. */
export function dietaryLabel(p: Person): string {
  return [p.meal ?? [], [...p.restrictions].sort()].flat().join(" + ") || NO_REQUIREMENT;
}

const rank = (label: string) => {
  if (label === NO_REQUIREMENT) return 999;
  const i = MEALS.findIndex((m) => label === m || label.startsWith(`${m} +`));
  return i === -1 ? 500 : i * 10 + (label.includes("+") ? 5 : 0);
};
export function countDietary(people: readonly Person[]): [label: string, count: number][] {
  const counts = new Map<string, number>();
  for (const p of people) counts.set(dietaryLabel(p), (counts.get(dietaryLabel(p)) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b));
}
export function countAllergies(people: readonly Person[]): [label: string, count: number][] {
  const counts = new Map<string, number>();
  for (const p of people) for (const a of p.allergies) counts.set(a, (counts.get(a) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a.localeCompare(b));
}

const MENTIONS_ALLERGY = /allerg|intoleran|anaphyla|coeliac|celiac|एलर्जी|ॲलर्जी|अ‍ॅलर्जी|epipen/i;
const DENIES_ALLERGY = /\b(no|not|without|none|nil|don'?t have( any)?|koi)\b[^.!?\n]{0,25}(allerg|intoleran)|allerg(y|ies)\s*[:-]?\s*(none|nil|no|nahi)\b|not allergic/i;
/** Safety net: the guest talked about an allergy, so a human looks if the model extracted none. */
export const mentionsAllergy = (text: string) => MENTIONS_ALLERGY.test(text) && !DENIES_ALLERGY.test(text);
export { isBlank as isBlankPerson };
