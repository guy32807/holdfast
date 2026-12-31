import { inWorkspace, one, type Tx } from "../../platform/db.ts";
import { log } from "../../platform/log.ts";
import { record } from "../integrations/events.ts";

/**
 * How far back each run looks again. updated_at is the time a transaction began, so a slow one can appear with a time
 * that a run has already passed. Reading the last minutes twice is cheap, and the upsert makes it harmless.
 */
const OVERLAP = "5 minutes";

const FACTS = `
  insert into mart.bookings (workspace_id, booking_id, account_id, brand_id, asked_brand_id, venue_id, room_id,
    event_date, room_days, status, currency, total_cents)
  select k.workspace_id, k.id, k.account_id, v.brand_id, k.asked_brand_id, v.id, k.room_id,
    k.event_date, k.days * case k.day_part when 'full_day' then 1 else 0.5 end, k.status, k.currency, k.total_cents
  from bookings k join rooms r on r.id = k.room_id join venues v on v.id = r.venue_id
  where k.updated_at > $1::timestamptz - interval '${OVERLAP}'
  on conflict (workspace_id, booking_id) do update set status = excluded.status, total_cents = excluded.total_cents
    where (mart.bookings.status, mart.bookings.total_cents) is distinct from (excluded.status, excluded.total_cents)
  returning 1`;

const SCORES = `
  insert into mart.accounts (workspace_id, account_id, events, brands_used, last_event, next_event, stage)
  select workspace_id, account_id, events, brands_used, last_event, next_event,
    case when brands_used > 1 then 'multi-brand'
         when next_event is not null then 'active'
         when last_event < current_date - 180 then 'quiet'
         when events > 0 then 'active' else 'new' end
  from (
    select workspace_id, account_id,
      count(*) filter (where status = 'confirmed')::int as events,
      count(distinct brand_id) filter (where status = 'confirmed')::int as brands_used,
      max(event_date) filter (where status = 'confirmed' and event_date < current_date) as last_event,
      min(event_date) filter (where status = 'confirmed' and event_date >= current_date) as next_event
    from mart.bookings group by workspace_id, account_id) f
  on conflict (workspace_id, account_id) do update set events = excluded.events, brands_used = excluded.brands_used,
    last_event = excluded.last_event, next_event = excluded.next_event, stage = excluded.stage`;

/** Each check returns the number of rows that are wrong. A report on wrong numbers is worse than no report. */
const CHECKS: Record<string, string> = {
  "every booking has arrived": `select count(*)::int as wrong from bookings k
    where not exists (select from mart.bookings m where m.booking_id = k.id)`,
  "the money adds up": `select count(*)::int as wrong from (
      select currency, sum(total_cents) from bookings where status = 'confirmed' group by currency
      except select currency, sum(total_cents) from mart.bookings where status = 'confirmed' group by currency) x`,
  "no room is sold for more than its days": `select count(*)::int as wrong from (
      select room_id, event_date from mart.bookings where status in ('held', 'confirmed')
      group by room_id, event_date having sum(least(room_days, 1)) > 1.5) x`,
};

export interface Run {
  rowsChanged: number;
  checks: Record<string, number>;
  ok: boolean;
  scoresSent: number;
  at?: Date;
}

/** Brings the warehouse up to date, checks it, and queues changed scores for Salesforce. */
export async function runPipeline(workspace: string): Promise<Run> {
  return inWorkspace(
    workspace,
    async (tx) => {
      await tx.query("select pg_advisory_xact_lock(7205, hashtext($1))", [workspace]);
      const last = await one(tx.query<{ watermark: string }>("select watermark::text from mart.runs where ok order by id desc limit 1"));
      const changed = await tx.query(FACTS, [last?.watermark ?? "2000-01-01"]);
      await tx.query(SCORES);
      const checks: Record<string, number> = {};
      for (const [name, sql] of Object.entries(CHECKS)) checks[name] = (await one(tx.query<{ wrong: number }>(sql)))?.wrong ?? 0;
      const ok = Object.values(checks).every((wrong) => wrong === 0);
      await tx.query("insert into mart.runs (workspace_id, watermark, rows_changed, checks, ok) values ($1, now(), $2, $3, $4)", [
        workspace,
        changed.length,
        JSON.stringify(checks),
        ok,
      ]);
      // Wrong numbers stay here. They never reach the screen of someone who is about to call a client.
      const scoresSent = ok ? await sendScores(tx, workspace) : 0;
      log(ok ? "info" : "error", "pipeline.run", { rows: changed.length, ok, scoresSent });
      return { rowsChanged: changed.length, checks, ok, scoresSent };
    },
    { snapshot: true },
  );
}

/** Reverse ETL. Only accounts whose stage has changed since the last time, because Salesforce counts every call. */
async function sendScores(tx: Tx, workspace: string): Promise<number> {
  const changed = await tx.query<{ id: string }>(
    "update mart.accounts set sent_stage = stage where sent_stage is distinct from stage returning account_id as id",
  );
  for (const { id } of changed) await record(tx, workspace, "account.scored", id, "pipeline");
  return changed.length;
}

export const lastRun = (tx: Tx) =>
  one(tx.query<Run>(`select rows_changed as "rowsChanged", checks, ok, at from mart.runs order by id desc limit 1`));
