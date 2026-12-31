import type { DayPart } from "./schedule.ts";

const PART_PERCENT: Record<DayPart, number> = { morning: 60, afternoon: 60, evening: 80, full_day: 100 };

export interface PriceInput {
  dayRateCents: number;
  cateringCents: number;
  dayPart: DayPart;
  days: number;
  guests: number;
  catering: boolean;
}

/** Whole cents, before tax. The same function prices the search, the hold and the tests. */
export function price(input: PriceInput): { roomCents: number; cateringCents: number; totalCents: number } {
  const roomCents = Math.round((input.dayRateCents * PART_PERCENT[input.dayPart]) / 100) * input.days;
  const cateringCents = input.catering ? input.cateringCents * input.guests * input.days : 0;
  return { roomCents, cateringCents, totalCents: roomCents + cateringCents };
}

export function money(cents: number, currency: string): string {
  return new Intl.NumberFormat(currency === "GBP" ? "en-GB" : "en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
  }).format(cents / 100);
}
