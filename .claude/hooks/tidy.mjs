// Runs after an agent has changed a file: formats it, so that nobody spends a review on spaces.
import { spawnSync } from "node:child_process";
import { text } from "node:stream/consumers";

const { tool_input: input } = JSON.parse(await text(process.stdin));
if (/\.(tsx?|mjs|json|css)$/.test(input?.file_path ?? "")) {
  spawnSync("npx", ["biome", "check", "--write", input.file_path], { cwd: process.env.CLAUDE_PROJECT_DIR, stdio: "ignore" });
}
