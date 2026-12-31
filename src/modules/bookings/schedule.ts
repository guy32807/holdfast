export const DAY_PARTS = ["morning", "afternoon", "evening", "full_day"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

/** Local hours at the venue. Every event also keeps the room for one more hour, to turn it around. */
export const HOURS: Record<DayPart, { from: string; to: string; label: string }> = {
  morning: { from: "08:00", to: "12:00", label: "Morning" },
  afternoon: { from: "13:00", to: "17:00", label: "Afternoon" },
  evening: { from: "18:00", to: "23:00", label: "Evening" },
  full_day: { from: "08:00", to: "17:00", label: "Full day" },
};

/**
 * SQL for the time a room is taken, from the local date at the venue. PostgreSQL knows the time zone rules,
 * so an event on the day the clocks change still starts at eight.
 */
export function duringSql(date: string, days: string, part: string, timezone: string): string {
  const time = (edge: "from" | "to") => `case ${part} ${DAY_PARTS.map((p) => `when '${p}' then time '${HOURS[p][edge]}'`).join(" ")} end`;
  return `tstzrange(
    ((${date})::date + ${time("from")}) at time zone ${timezone},
    ((${date})::date + (${days})::int - 1 + ${time("to")}) at time zone ${timezone} + interval '1 hour')`;
}
