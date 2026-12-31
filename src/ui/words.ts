import { HOURS } from "../modules/bookings/schedule.ts";
import type { Brief, Field } from "../modules/briefs/brief.ts";

export const day = (iso: string, style: "long" | "short" = "long") =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(style === "long" ? { year: "numeric" } : {}),
  });

export const moment = (at: Date | string) =>
  new Date(at).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export const LAYOUT = { theatre: "Theatre, in rows", cabaret: "Cabaret, at round tables", standing: "Standing" } as const;
export const NEED = {
  catering: "Catering",
  streaming: "Live stream",
  step_free: "Step-free access",
  breakout: "Breakout rooms",
  daylight: "Daylight",
} as const;

export function say(field: Field, brief: Brief): string | null {
  const fact = brief[field];
  if (!fact) return null;
  switch (field) {
    case "date":
      return day(fact.value as string);
    case "dayPart":
      return HOURS[fact.value as keyof typeof HOURS].label;
    case "layout":
      return LAYOUT[fact.value as keyof typeof LAYOUT];
    case "needs":
      return (fact.value as (keyof typeof NEED)[]).map((n) => NEED[n]).join(", ");
    case "budget":
      return `${brief.city?.value === "London" ? "£" : "$"}${(fact.value as number).toLocaleString("en-US")}`;
    default:
      return String(fact.value);
  }
}

export const EVENT: Record<string, string> = {
  "booking.held": "Held",
  "booking.confirmed": "Confirmed",
  "booking.released": "Released",
  "booking.cancelled": "Cancelled",
  "booking.paid": "Paid",
  "booking.imported": "Came over from the old system",
  "booking.repair": "Sent to NetSuite again",
  "account.scored": "Account stage changed",
};
export const SYSTEM: Record<string, string> = { salesforce: "Salesforce", netsuite: "NetSuite" };
