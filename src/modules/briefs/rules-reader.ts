import type { Need, RawBrief, Reader } from "./brief.ts";

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH = MONTHS.map((m) => (m === "may" ? m : `${m.slice(0, 3)}(?:${m.slice(3)}|t)?`)).join("|");
const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

const two = (n: number) => String(n).padStart(2, "0");

function readDate(text: string, receivedOn: string): RawBrief["date"] {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return { value: iso[0], quote: iso[0] };
  const monthFirst = text.match(new RegExp(`\\b(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(20\\d\\d))?`, "i"));
  const dayFirst = text.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+of)?\\s+(${MONTH})\\b\\.?(?:,?\\s+(20\\d\\d))?`, "i"));
  const hit = dayFirst ?? monthFirst;
  if (!hit) return null;
  const [name, day] = dayFirst ? [hit[2], hit[1]] : [hit[1], hit[2]];
  const month = MONTHS.findIndex((m) => m.startsWith((name ?? "").toLowerCase().slice(0, 3))) + 1;
  const monthDay = `${two(month)}-${two(Number(day))}`;
  const year = Number(receivedOn.slice(0, 4));
  // Without a year, people mean the next time that day comes round.
  const guess = `${year}-${monthDay}` >= receivedOn ? year : year + 1;
  return { value: `${hit[3] ?? guess}-${monthDay}`, quote: hit[0] };
}

function first<T>(text: string, options: [RegExp, T][]): { value: T; quote: string } | null {
  for (const [pattern, value] of options) {
    const hit = text.match(pattern);
    if (hit) return { value, quote: hit[0] };
  }
  return null;
}

const NEED_PATTERNS: [RegExp, Need][] = [
  [/\b(?:catering|lunch|dinner|breakfast|canap[eé]s|food|drinks)\b/i, "catering"],
  [/\b(?:live[- ]?stream\w*|stream\w*|hybrid|remote (?:guests|attendees|colleagues)|webcast)\b/i, "streaming"],
  [/\b(?:step[- ]free|wheelchairs?|accessible|elevator)\b/i, "step_free"],
  [/\b(?:break[- ]?outs?(?: rooms?)?|smaller rooms)\b/i, "breakout"],
  [/\b(?:daylight|natural light|windows)\b/i, "daylight"],
];

/**
 * Plain patterns. Free, instant, the same answer every time, and easy to read when they are wrong.
 * They miss anything said in an unusual way, which is what a model is for. evals/ measures how much.
 */
export const rulesReader: Reader = {
  name: "rules",
  async read(text, receivedOn) {
    const guests =
      text.match(
        /\b(\d{1,3}(?:,\d{3})|\d{1,4})\s*(?:-\s*)?(?:people|guests|attendees|delegates|pax|persons|participants|colleagues|staff|seats|of us)\b/i,
      ) ?? text.match(/\b(?:group|party|team|audience) of (?:about |around |roughly )?(\d{1,4})\b/i);
    const days = text.match(/\b(one|two|three|four|five|[1-5])[- ]days?\b/i);
    const budget = text.match(/[$£]\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.\d\d)?\s?(k\b)?/i);
    const needs = NEED_PATTERNS.flatMap(([pattern, need]) => {
      const hit = text.match(pattern);
      return hit ? [{ value: need, quote: hit[0] }] : [];
    });
    return {
      date: readDate(text, receivedOn),
      days: days ? { value: WORDS[(days[1] ?? "").toLowerCase()] ?? Number(days[1]), quote: days[0] } : null,
      dayPart: first(text, [
        [/\b(?:full|whole|all)[- ]day\b/i, "full_day" as const],
        [/\bevening\b|\bafter work\b|\bnight\b/i, "evening" as const],
        [/\bafternoon\b/i, "afternoon" as const],
        [/\bmorning\b/i, "morning" as const],
      ]),
      guests: guests ? { value: Number((guests[1] ?? "").replace(/,/g, "")), quote: guests[0] } : null,
      layout: first(text, [
        [/\b(?:theatre|theater|lecture|auditorium)[- ]?(?:style)?\b|\bin rows\b/i, "theatre" as const],
        [/\b(?:cabaret|round tables|banquet|workshop tables)\b/i, "cabaret" as const],
        [/\b(?:standing|reception|cocktail|mingl\w+)\b/i, "standing" as const],
      ]),
      city: first(text, [
        [/\b(?:new york|nyc|manhattan)\b/i, "New York" as const],
        [/\bchicago\b/i, "Chicago" as const],
        [/\blondon\b/i, "London" as const],
      ]),
      budget: budget ? { value: Number((budget[1] ?? "").replace(/,/g, "")) * (budget[2] ? 1000 : 1), quote: budget[0] } : null,
      needs,
    };
  },
};
