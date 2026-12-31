import { type Brief, FIELD_NAMES, type Field, type RawBrief, type Reader, verify } from "../src/modules/briefs/brief.ts";
import { type Case, RECEIVED } from "./cases.ts";

export interface Tally {
  right: number;
  /** Said something that isn't so. The expensive kind: a client gets an offer for the wrong day. */
  wrong: number;
  /** Left empty although the text says it. The cheap kind: we ask the client. */
  missed: number;
}
export interface Result {
  reader: string;
  cases: number;
  /** Enquiries whose date, city and group size are all as a person would write them, gaps included. */
  ready: number;
  failed: number;
  total: Tally;
  fields: Record<Field, Tally>;
  kinds: Record<string, { cases: number; ready: number }>;
  medianMs: number;
  mistakes: string[];
}
export interface Answer {
  id: string;
  /** Null when the reader failed or answered in the wrong shape. */
  raw: RawBrief | null;
  ms: number;
}

const inOrder = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);
const same = (a: unknown, b: unknown) => inOrder(a) === inOrder(b);
const zero = (): Tally => ({ right: 0, wrong: 0, missed: 0 });

/** Asks the reader once for every case. The answers are kept, so scoring them again costs nothing. */
export async function ask(reader: Reader, cases: Case[]): Promise<Answer[]> {
  const answers: Answer[] = [];
  for (const c of cases) {
    const started = performance.now();
    const raw = await reader.read(c.text, RECEIVED).catch(() => null);
    answers.push({ id: c.id, raw, ms: Math.round(performance.now() - started) });
  }
  return answers;
}

/** The answer as the model gave it, for measuring what the check is worth. */
function unchecked({ needs, ...facts }: RawBrief): Brief {
  const given = Object.entries(facts).filter(([, claim]) => claim && claim.value !== null);
  return { ...Object.fromEntries(given), ...(needs?.length ? { needs: { value: needs.map((n) => n.value) } } : {}) } as Brief;
}

export function score(reader: string, cases: Case[], answers: Answer[], options: { check?: boolean } = {}): Result {
  const fields = Object.fromEntries(FIELD_NAMES.map((f) => [f, zero()])) as Record<Field, Tally>;
  const kinds: Result["kinds"] = {};
  const mistakes: string[] = [];
  let ready = 0;
  for (const c of cases) {
    const raw = answers.find((a) => a.id === c.id)?.raw ?? {};
    const brief = options.check === false ? unchecked(raw) : verify(raw, c.text, RECEIVED).brief;
    for (const f of FIELD_NAMES) {
      const got = brief[f]?.value;
      const want = c.expect[f];
      if (got === undefined && want === undefined) continue;
      // One day is what an unsaid number of days means everywhere in the app.
      if (f === "days" && (got ?? 1) === (want ?? 1)) continue;
      const verdict = got === undefined ? "missed" : same(got, want) ? "right" : "wrong";
      fields[f][verdict]++;
      if (verdict === "missed") mistakes.push(`${c.id} ${f}: missed`);
      if (verdict === "wrong") mistakes.push(`${c.id} ${f}: ${JSON.stringify(got)}, not ${JSON.stringify(want ?? null)}`);
    }
    const ok = (["date", "city", "guests"] as const).every((f) => same(brief[f]?.value ?? null, c.expect[f] ?? null));
    const kind = kinds[c.kind] ?? { cases: 0, ready: 0 };
    kinds[c.kind] = { cases: kind.cases + 1, ready: kind.ready + (ok ? 1 : 0) };
    if (ok) ready++;
  }
  const total = zero();
  for (const t of Object.values(fields)) for (const k of ["right", "wrong", "missed"] as const) total[k] += t[k];
  const times = answers.map((a) => a.ms).sort((a, b) => a - b);
  const failed = answers.filter((a) => a.raw === null).length;
  const medianMs = times[Math.floor(times.length / 2)] ?? 0;
  return { reader, cases: cases.length, ready, failed, total, fields, kinds, medianMs, mistakes };
}
