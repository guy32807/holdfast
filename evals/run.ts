import { readFile, writeFile } from "node:fs/promises";
import { claudeReader, ollamaReader } from "../src/modules/briefs/model-reader.ts";
import { rulesReader } from "../src/modules/briefs/rules-reader.ts";
import { CASES } from "./cases.ts";
import { type Answer, ask, type Result, score } from "./score.ts";

// node evals/run.ts rules | claude | ollama:<model>   asks the reader, keeps its answers and scores them
// node evals/run.ts <reader> --replay                 scores the kept answers again, without a model
const [name = "rules", flag] = process.argv.slice(2);
const model = name.replace(/^ollama:/, "");
const file = (kind: string) => new URL(`results/${model.replace(/[^\w.-]+/g, "-")}.${kind}.json`, import.meta.url);
const reader = name === "rules" ? rulesReader : name === "claude" ? claudeReader() : ollamaReader(model);

const replay = flag === "--replay";
const answers: Answer[] = replay ? JSON.parse(await readFile(file("answers"), "utf8")) : await ask(reader, CASES);
if (!replay) await writeFile(file("answers"), `${JSON.stringify(answers, null, 1)}\n`);
const checked = score(reader.name, CASES, answers);
const unchecked = score(reader.name, CASES, answers, { check: false });
await writeFile(file("score"), `${JSON.stringify({ ...checked, withoutCheck: unchecked.total }, null, 2)}\n`);

const line = (label: string, r: Result) =>
  console.log(label.padEnd(18), `ready ${r.ready}/${r.cases}`, JSON.stringify(r.total), `failed ${r.failed}, median ${r.medianMs} ms`);
line("with the check", checked);
line("without the check", unchecked);
console.log(JSON.stringify(checked.kinds));
console.log(checked.mistakes.join("\n"));
