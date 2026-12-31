import type { Tx } from "../../platform/db.ts";

export const systems = (tx: Tx) =>
  tx.query<{ system: "salesforce" | "netsuite"; down: boolean; delivered: number; waiting: number; stuck: number; records: number }>(
    `select s.system, exists (select from sim.outages o where o.system = s.system) as down,
       count(d.id) filter (where d.status = 'delivered')::int as delivered,
       count(d.id) filter (where d.status in ('waiting', 'sending'))::int as waiting,
       count(d.id) filter (where d.status = 'stuck')::int as stuck,
       (select count(*)::int from sim.records r where r.system = s.system) as records
     from unnest(array['salesforce', 'netsuite']) as s(system) left join deliveries d on d.destination = s.system
     group by s.system order by s.system desc`,
  );

export const recentMessages = (tx: Tx) =>
  tx.query<{
    id: string;
    type: string;
    destination: string;
    status: string;
    attempts: number;
    error: string | null;
    about: string | null;
    bookingId: string | null;
    at: Date;
  }>(
    `select d.id, e.type, d.destination, d.status, d.attempts, d.last_error as error, coalesce(k.reference, a.name) as about, k.id as "bookingId", e.at
     from deliveries d join events e on e.id = d.event_id
       left join bookings k on k.id = d.subject_id left join accounts a on a.id = d.subject_id
     order by (d.status = 'delivered'), d.id desc limit 20`,
  );
