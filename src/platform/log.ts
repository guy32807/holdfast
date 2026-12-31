type Fields = Record<string, string | number | boolean | null | undefined>;

/** One JSON line per fact. Never pass an enquiry's text, a contact or a token. */
export function log(level: "info" | "warn" | "error", event: string, fields: Fields = {}): void {
  if (process.env.LOG === "off") return;
  console[level](JSON.stringify({ level, event, ...fields }));
}
