import { chosenReader } from "../../../modules/briefs/read.ts";
import { asSystem, database, one } from "../../../platform/db.ts";
import { log } from "../../../platform/log.ts";

export const dynamic = "force-dynamic";

/** Ready for visitors: the database answers and has its tables. Also how much is waiting to be sent. */
export async function GET(): Promise<Response> {
  try {
    const row = await asSystem((tx) =>
      one(
        tx.query<{ stuck: number; oldest: number }>(
          `select count(*) filter (where status = 'stuck')::int as stuck,
         coalesce(extract(epoch from now() - min(next_attempt_at) filter (where status = 'waiting')), 0)::int as oldest from deliveries`,
        ),
      ),
    );
    return Response.json({
      ok: true,
      database: (await database()).kind,
      reader: chosenReader().name,
      stuck: row?.stuck,
      oldestWaitingSeconds: Math.max(0, row?.oldest ?? 0),
    });
  } catch (error) {
    log("error", "not.ready", { kind: (error as Error).name });
    return Response.json({ ok: false }, { status: 503 });
  }
}
