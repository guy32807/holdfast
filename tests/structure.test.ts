import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CASES } from "../evals/cases.ts";
import { ask, score } from "../evals/score.ts";
import { verify } from "../src/modules/briefs/brief.ts";
import { rulesReader } from "../src/modules/briefs/rules-reader.ts";
import { highlight } from "../src/ui/highlight.ts";

const files = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f));
const imports = (file: string) =>
  [...readFileSync(path.join("src", file), "utf8").matchAll(/from "([^"]+)"/g)].map(([, to = ""]) =>
    to.startsWith(".") ? path.normalize(path.join(path.dirname(file), to)) : to,
  );

/** The shape of the code, kept by a test, because people and agents both forget rules that are only written down. */
describe("the structure", () => {
  const within = (folder: string) => files.filter((f) => f.startsWith(folder));
  it("keeps the platform free of the business", () => {
    for (const f of within("platform/"))
      expect(
        imports(f).filter((i) => /^(modules|app|ui)\//.test(i)),
        f,
      ).toEqual([]);
  });
  it("keeps the business free of the web", () => {
    for (const f of within("modules/"))
      expect(
        imports(f).filter((i) => /^(app|ui)\/|^next|^react/.test(i)),
        f,
      ).toEqual([]);
  });
  it("keeps the rules pure: no database, no network, no clock", () => {
    const pure = [
      "bookings/pricing.ts",
      "bookings/lifecycle.ts",
      "bookings/schedule.ts",
      "briefs/brief.ts",
      "briefs/rules-reader.ts",
      "venues/match.ts",
      "identity/policy.ts",
    ];
    for (const f of pure) {
      expect(
        imports(`modules/${f}`).filter((i) => /db\.ts|^node:|^pg$/.test(i)),
        f,
      ).toEqual([]);
      expect(readFileSync(`src/modules/${f}`, "utf8"), f).not.toMatch(/fetch\(|Date\.now|new Date\(\)/);
    }
  });
  it("lets only the simulator and the seed of the demo touch the simulated systems", () => {
    const users = files.filter((f) => readFileSync(path.join("src", f), "utf8").includes("sim."));
    expect(users.sort()).toEqual([
      "app/actions.ts",
      "modules/integrations/reconcile.ts",
      "modules/integrations/simulator.ts",
      "modules/integrations/status.ts",
    ]);
  });
  it("puts no value into SQL by hand", () => {
    // Only names and pieces from our own constants may be inside ${} in a query; values go through $1.
    const allowed = /^(SELECT|ROOM|BLOCKS|OVERLAP|LIFETIME|during|duringSql\(.*|duringSql)$/s;
    for (const f of files) {
      for (const [, sql = ""] of readFileSync(path.join("src", f), "utf8").matchAll(/query(?:<[^`]*?>)?\(\s*`([^`]*)`/g)) {
        for (const [, inside = ""] of sql.matchAll(/\$\{([^}]*)\}/g)) expect(inside.trim(), f).toMatch(allowed);
      }
    }
  });
});

describe("the evaluation", () => {
  it("has clean cases: known ids, and every expected fact is an allowed value", () => {
    expect(new Set(CASES.map((c) => c.id)).size).toBe(CASES.length);
    for (const c of CASES) {
      const { needs, ...facts } = c.expect as Record<string, unknown> & { needs?: unknown[] };
      const proof = { value: 0, quote: "x" };
      const raw = {
        ...Object.fromEntries(Object.entries(facts).map(([k, value]) => [k, { ...proof, value }])),
        needs: needs?.map((value) => ({ value, quote: "x" })),
      };
      expect(verify(raw, "x", "2027-01-04").dropped, c.id).toEqual([]);
    }
  });
  it("holds the line: the rules may not get worse than they are", async () => {
    const result = score("rules", CASES, await ask(rulesReader, CASES));
    expect(result.ready).toBeGreaterThanOrEqual(24);
    expect(result.total.wrong).toBeLessThanOrEqual(12);
    expect(result.kinds.plain).toEqual({ cases: 9, ready: 9 });
  });
});

it("marks the words behind each fact and loses none of the text", async () => {
  const text = "Lunch for 25 people in London, please. LUNCH for all.";
  const { brief } = verify(await rulesReader.read(text, "2027-01-04"), text, "2027-01-04");
  const pieces = highlight(text, brief);
  expect(pieces.map((p) => p.text).join("")).toBe(text);
  expect(pieces.filter((p) => p.field).map((p) => [p.field, p.text])).toEqual([
    ["needs", "Lunch"],
    ["guests", "25 people"],
    ["city", "London"],
  ]);
});
