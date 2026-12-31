import { z } from "zod";

const Env = z.object({
  DATABASE_URL: z.string().optional(),
  APP_SECRET: z.string().min(32).optional(),
  CRON_SECRET: z.string().min(16).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  READER: z.enum(["rules", "claude"]).default("rules"),
});

/** Checked when first used, so a bad setting stops the app with its name instead of failing later. */
export function env() {
  return Env.parse(process.env);
}

const DEV_SECRET = "only-for-your-own-machine-never-for-production";

/** Signs sessions, agent tokens and webhooks. Each use gets its own key, so one can't stand in for another. */
export function secretFor(use: "session" | "agent" | "webhook"): string {
  const { APP_SECRET } = env();
  if (!APP_SECRET && process.env.VERCEL) throw new Error("APP_SECRET is not set");
  return `${use}:${APP_SECRET ?? DEV_SECRET}`;
}
