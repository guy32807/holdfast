import { z } from "zod";
import { DAY_PARTS } from "../bookings/schedule.ts";

export const CITIES = ["New York", "Chicago", "London"] as const;
export const LAYOUTS = ["theatre", "cabaret", "standing"] as const;
export const NEEDS = ["catering", "streaming", "step_free", "breakout", "daylight"] as const;
export type Layout = (typeof LAYOUTS)[number];
export type Need = (typeof NEEDS)[number];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const date = new Date(`${v}T00:00:00Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v);
  }, "not a real date");

/** The facts we need before we can offer a room. */
export const FIELDS = {
  date: isoDate,
  days: z.number().int().min(1).max(5),
  dayPart: z.enum(DAY_PARTS),
  guests: z.number().int().min(1).max(2000),
  layout: z.enum(LAYOUTS),
  city: z.enum(CITIES),
  budget: z.number().int().min(1).max(5_000_000),
  needs: z.array(z.enum(NEEDS)).max(NEEDS.length),
} as const;
export type Field = keyof typeof FIELDS;
export const FIELD_NAMES = Object.keys(FIELDS) as Field[];

type Value<F extends Field> = z.infer<(typeof FIELDS)[F]>;

/** A fact with the client's own words that support it. `person` means that somebody typed it in. */
export interface Fact<T> {
  value: T;
  quote: string | null;
  from: "text" | "person";
}
export type Brief = { [F in Field]?: Fact<Value<F>> };

/** What a reader hands over. Nothing in it is trusted yet. */
export interface Claim {
  value: unknown;
  quote: string;
}
export type RawBrief = Partial<Record<Exclude<Field, "needs">, Claim | null>> & { needs?: Claim[] };

export interface Reader {
  readonly name: string;
  read(text: string, receivedOn: string): Promise<RawBrief>;
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s+/g, " ")
    .trim();

/** A quote that shows a number must show this number, and an event can't lie in the past. */
function fits(field: Field, value: unknown, quote: string, receivedOn: string): boolean {
  if (field === "date") return (value as string) >= receivedOn;
  if (field !== "guests") return true;
  const numbers = quote.replace(/,/g, "").match(/\d+/g);
  return !numbers || numbers.includes(String(value));
}

/**
 * Keeps a fact only if its value is allowed and its quote is really in the text. A model that invents
 * a guest count then can't get it past this point: the field stays empty and we ask the client.
 */
export function verify(raw: RawBrief, text: string, receivedOn: string): { brief: Brief; dropped: Field[] } {
  const haystack = plain(text);
  const brief: Record<string, Fact<unknown>> = {};
  const dropped: Field[] = [];
  const inText = (quote: string | null | undefined) => Boolean(quote && plain(quote) && haystack.includes(plain(quote)));

  for (const field of FIELD_NAMES) {
    if (field === "needs") continue;
    const claim = raw[field];
    if (claim?.value === null || claim?.value === undefined) continue;
    const parsed = FIELDS[field].safeParse(claim.value);
    if (parsed.success && inText(claim.quote) && fits(field, parsed.data, plain(claim.quote), receivedOn)) {
      brief[field] = { value: parsed.data, quote: claim.quote.trim(), from: "text" };
    } else {
      dropped.push(field);
    }
  }

  // Each need stands or falls by its own quote. One good quote must not carry four invented needs.
  const claims = raw.needs ?? [];
  const proven = claims.filter((c) => inText(c.quote) && FIELDS.needs.element.safeParse(c.value).success);
  if (proven.length) {
    brief.needs = { value: [...new Set(proven.map((c) => c.value))], quote: proven.map((c) => c.quote.trim()).join(" … "), from: "text" };
  }
  if (proven.length < claims.length) dropped.push("needs");
  return { brief: brief as Brief, dropped };
}

const QUESTIONS: Partial<Record<Field, string>> = {
  date: "Which date do you have in mind?",
  guests: "How many people do you expect?",
  city: "Which city should it be in?",
};

/** The questions to send back. Everything else has a sensible default. */
export function questions(brief: Brief): { field: Field; question: string }[] {
  return FIELD_NAMES.flatMap((field) => {
    const question = QUESTIONS[field];
    return question && !brief[field] ? [{ field, question }] : [];
  });
}

export interface Request {
  date: string;
  days: number;
  dayPart: (typeof DAY_PARTS)[number];
  guests: number;
  layout: Layout;
  city: (typeof CITIES)[number];
  budgetCents: number | null;
  needs: Need[];
}

/** A brief that is complete enough to search with, or null. */
export function toRequest(brief: Brief): Request | null {
  if (!brief.date || !brief.guests || !brief.city) return null;
  return {
    date: brief.date.value,
    guests: brief.guests.value,
    city: brief.city.value,
    days: brief.days?.value ?? 1,
    dayPart: brief.dayPart?.value ?? "full_day",
    layout: brief.layout?.value ?? "theatre",
    budgetCents: brief.budget ? brief.budget.value * 100 : null,
    needs: brief.needs?.value ?? [],
  };
}
