import type { Tx } from "../../platform/db.ts";

export type Destination = "salesforce" | "netsuite";

/** Who needs to hear about what. Finance's system only learns of a booking once it is real money. */
const LISTENERS: Record<string, Destination[]> = {
  "booking.held": ["salesforce"],
  "booking.released": ["salesforce"],
  "booking.confirmed": ["salesforce", "netsuite"],
  "booking.cancelled": ["salesforce", "netsuite"],
  "booking.paid": ["salesforce"],
  "booking.repair": ["netsuite"],
  "account.scored": ["salesforce"],
};
export type EventType = keyof typeof LISTENERS;

/** Records what happened and queues the messages about it. Call it inside the transaction that makes the change. */
export async function record(tx: Tx, workspace: string, type: EventType, subject: string, actor: string, data: object = {}): Promise<void> {
  await tx.query(
    `with event as (
       insert into events (workspace_id, type, subject_id, actor, data) values ($1, $2, $3, $4, $5) returning id
     )
     insert into deliveries (workspace_id, event_id, subject_id, destination)
     select $1, event.id, $3, d from event, unnest($6::text[]) as d`,
    [workspace, type, subject, actor, JSON.stringify(data), LISTENERS[type] ?? []],
  );
}
