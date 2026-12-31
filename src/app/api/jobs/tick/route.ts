import { timingSafeEqual } from "node:crypto";
import { tick } from "../../../../modules/jobs.ts";
import { env } from "../../../../platform/env.ts";

export const maxDuration = 60;

/** The clock: Vercel's cron or AWS EventBridge calls this with the shared secret. */
export async function GET(request: Request): Promise<Response> {
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${env().CRON_SECRET ?? ""}`);
  if (!env().CRON_SECRET || given.length !== wanted.length || !timingSafeEqual(given, wanted)) return new Response(null, { status: 401 });
  return Response.json(await tick());
}
export const POST = GET;
