import { asSystem, inWorkspace, one, type Tx } from "../../platform/db.ts";
import { log } from "../../platform/log.ts";
import { getBooking } from "../bookings/bookings.ts";
import { type Connection, netsuite, SendError, salesforce } from "./adapters.ts";
import type { Destination } from "./events.ts";
import { connect } from "./simulator.ts";

export const MAX_ATTEMPTS = 6;
const LEASE_SECONDS = 60;

/** 5 s, 20 s, 80 s, 5 min, 21 min, with some noise so that a thousand retries don't arrive together. */
export function retryInSeconds(attempt: number, noise = Math.random()): number {
  return Math.round(5 * 4 ** (attempt - 1) * (0.8 + 0.4 * noise));
}

interface Claim {
  id: number;
  workspace: string;
  subject: string;
  destination: Destination;
  type: string;
  attempts: number;
}

/**
 * Takes messages that are due. A lease, not a lock: nothing stays open while we wait for the other system,
 * and if this process dies, the message becomes due again.
 *
 * Only the newest message about a booking is sent, and never two at once. Each one carries the booking as it is
 * now, so the older ones have nothing left to say.
 */
async function claim(tx: Tx, limit: number, workspace: string | null): Promise<Claim[]> {
  await tx.query("select pg_advisory_xact_lock(7204)");
  return tx.query<Claim>(
    `update deliveries d set status = 'sending', attempts = attempts + 1, next_attempt_at = now() + make_interval(secs => $1)
     from events e
     where e.id = d.event_id and d.id in (
       select c.id from deliveries c
       where c.status in ('waiting', 'sending') and c.next_attempt_at <= now()
         and ($3::uuid is null or c.workspace_id = $3)
         and not exists (
           select from deliveries o
           where o.subject_id = c.subject_id and o.destination = c.destination and o.id <> c.id
             and ((o.status = 'sending' and o.next_attempt_at > now()) or (o.id > c.id and o.status in ('waiting', 'sending'))))
       order by c.next_attempt_at limit $2)
     returning d.id, d.workspace_id as workspace, d.subject_id as subject, d.destination, d.attempts, e.type`,
    [LEASE_SECONDS, limit, workspace],
  );
}

async function deliver(message: Claim, at: Connection): Promise<void> {
  if (message.type === "account.scored") {
    const account = await inWorkspace(message.workspace, (tx) =>
      one(
        tx.query<Parameters<ReturnType<typeof salesforce>["account"]>[0]>(
          `select a.id, a.name, m.stage, m.events, m.last_event as "lastEvent"
       from mart.accounts m join accounts a on a.id = m.account_id where a.id = $1`,
          [message.subject],
        ),
      ),
    );
    if (account) await salesforce(at).account(account);
    return;
  }
  const booking = await inWorkspace(message.workspace, (tx) => getBooking(tx, message.subject));
  if (!booking) return; // its workspace has been cleaned up
  await (message.destination === "salesforce" ? salesforce(at) : netsuite(at)).booking(booking);
}

async function settle(message: Claim, connection: typeof connect): Promise<boolean> {
  try {
    await deliver(message, connection(message.workspace, message.destination));
    await asSystem((tx) =>
      tx.query(
        `update deliveries set status = 'delivered', delivered_at = now(), last_error = null
       where subject_id = $1 and destination = $2 and id <= $3 and status <> 'delivered'`,
        [message.subject, message.destination, message.id],
      ),
    );
    return true;
  } catch (error) {
    const retry = !(error instanceof SendError) || error.retry;
    const stuck = !retry || message.attempts >= MAX_ATTEMPTS;
    // Our own bugs may carry data in their message, so only their kind is kept.
    const reason = error instanceof SendError ? error.message : `Unexpected ${(error as Error).name}`;
    await asSystem((tx) =>
      tx.query(
        `update deliveries set status = $2, last_error = $3, next_attempt_at = now() + make_interval(secs => $4)
       where id = $1 and status = 'sending' and attempts = $5`,
        [message.id, stuck ? "stuck" : "waiting", reason, retryInSeconds(message.attempts), message.attempts],
      ),
    );
    log(stuck ? "error" : "warn", stuck ? "delivery.stuck" : "delivery.retry", {
      delivery: message.id,
      to: message.destination,
      attempt: message.attempts,
      reason,
    });
    return false;
  }
}

/** Sends what is due. Safe to run from many places at once: after a click, from the clock, or by hand. */
export async function deliverDue(
  options: { workspace?: string; limit?: number; connection?: typeof connect } = {},
): Promise<{ sent: number; failed: number }> {
  const messages = await asSystem((tx) => claim(tx, options.limit ?? 25, options.workspace ?? null));
  const results = await Promise.all(messages.map((m) => settle(m, options.connection ?? connect)));
  const sent = results.filter(Boolean).length;
  return { sent, failed: results.length - sent };
}

/** After the other side is well again: everything that waits or got stuck is due now, with fresh attempts. */
export async function retryNow(tx: Tx): Promise<number> {
  const rows = await tx.query(
    `update deliveries set status = 'waiting', attempts = 0, next_attempt_at = now() where status in ('waiting', 'stuck') returning id`,
  );
  return rows.length;
}
