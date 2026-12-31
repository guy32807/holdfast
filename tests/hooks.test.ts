import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const guard = (file: string) =>
  spawnSync("node", [".claude/hooks/guard.mjs"], {
    input: JSON.stringify({ tool_input: { file_path: file } }),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() },
  });

describe("the guard for agents", () => {
  it.each(["db/migrations/001_core.sql", `${process.cwd()}/db/migrations/001_core.sql`, "evals/results/rules.score.json", ".env.local"])(
    "stops a change to %s",
    (file) => {
      const result = guard(file);
      expect(result.status).toBe(2);
      expect(result.stderr).not.toBe("");
    },
  );
  it.each(["db/migrations/999_new.sql", "src/app/page.tsx", "README.md"])("lets a change to %s through", (file) => {
    expect(guard(file).status).toBe(0);
  });
});
