import { inWorkspace, one } from "../../platform/db.ts";
import { netsuite } from "./adapters.ts";
import { record } from "./events.ts";
import { connect } from "./simulator.ts";

export interface Difference {
  bookingId: string;
  reference: string;
  currency: string;
  oursCents: number;
  theirsCents: number | null;
  what: string;
}

/**
 * Compares the money in our books with the money in NetSuite. Messages can all arrive and the two can still differ,
 * for example when somebody edits an order by hand. Only looking at both sides finds that.
 */
export async function reconcile(workspace: string, connection = connect): Promise<{ checked: number; differences: Difference[] }> {
  const ours = await inWorkspace(workspace, (tx) =>
    tx.query<{ id: string; reference: string; currency: string; total: number; status: string }>(
      `select k.id, k.reference, k.currency, k.total_cents as total, k.status from bookings k
       where exists (select from deliveries d where d.subject_id = k.id and d.destination = 'netsuite')
         and not exists (select from deliveries d where d.subject_id = k.id and d.destination = 'netsuite' and d.status <> 'delivered')
       order by k.updated_at desc limit 100`,
    ),
  );
  const api = netsuite(connection(workspace, "netsuite"));
  const differences: Difference[] = [];
  for (const b of ours) {
    const theirs = await api.order(b.id);
    const cancelled = b.status === "cancelled";
    const what = !theirs
      ? "NetSuite has no order"
      : theirs.cancelled !== cancelled
        ? `The order is ${theirs.cancelled ? "cancelled" : "still open"} there`
        : theirs.totalCents !== b.total
          ? "The amount differs"
          : null;
    if (what)
      differences.push({
        bookingId: b.id,
        reference: b.reference,
        currency: b.currency,
        oursCents: b.total,
        theirsCents: theirs?.totalCents ?? null,
        what,
      });
  }
  return { checked: ours.length, differences };
}

/** Our side is the source of truth for bookings, so a repair is simply sending the booking again. */
export async function repair(workspace: string, bookingId: string, actor: string): Promise<void> {
  await inWorkspace(workspace, (tx) => record(tx, workspace, "booking.repair", bookingId, actor));
}

/** For the demo: somebody changes an order in NetSuite by hand. */
export async function meddle(workspace: string): Promise<boolean> {
  return inWorkspace(workspace, async (tx) =>
    Boolean(
      await one(
        tx.query(
          `update sim.records set body = jsonb_set(body, '{total}', to_jsonb((body->>'total')::numeric - 500)), updated_at = now()
     where (system, type, external_id) = (
       select s.system, s.type, s.external_id from sim.records s join bookings k on k.id::text = s.external_id
       where s.system = 'netsuite' and s.type = 'salesOrder' and k.status = 'confirmed' order by random() limit 1)
     returning external_id`,
        ),
      ),
    ),
  );
}
