// Runs before an agent changes a file. Exit code 2 stops the change, and the agent reads the reason.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { text } from "node:stream/consumers";

const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
const { tool_input: input } = JSON.parse(await text(process.stdin));
const file = path.relative(root, path.resolve(root, input?.file_path ?? ""));

const inGit = () => execFileSync("git", ["ls-files", "--", file], { cwd: root, encoding: "utf8" }).trim() !== "";
const stop = (reason) => {
  console.error(reason);
  process.exit(2);
};

if (/^db\/migrations\/.+\.sql$/.test(file) && inGit()) {
  stop(`${file} may already have run somewhere, and it won't run again. Add a new migration with the next number.`);
}
if (/^evals\/results\//.test(file)) stop("Scores come from npm run eval. Don't write them by hand.");
if (/(^|\/)\.env/.test(file)) stop("Settings with secrets are for people. Name the setting you need in your answer.");
