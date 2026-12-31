import type { Tx } from "../../platform/db.ts";

export interface VenueUse {
  brandId: string;
  brand: string;
  venue: string;
  city: string;
  soldDays: number;
  heldDays: number;
  roomDays: number;
}

/** How full each venue is over the coming weeks. Weekdays only, since that is what these venues sell. */
export const occupancy = (tx: Tx, weeks: number) =>
  tx.query<VenueUse>(
    `with span as (select current_date + 1 as first, current_date + $1::int * 7 as last),
     capacity as (
       select v.id, count(*)::int as room_days from venues v join rooms r on r.venue_id = v.id, span,
         generate_series(span.first, span.last, interval '1 day') d
       where extract(isodow from d) < 6 group by v.id)
     select v.brand_id as "brandId", b.name as brand, v.name as venue, v.city, c.room_days as "roomDays",
       coalesce(sum(m.room_days) filter (where m.status = 'confirmed'), 0)::float as "soldDays",
       coalesce(sum(m.room_days) filter (where m.status = 'held'), 0)::float as "heldDays"
     from venues v join brands b on b.id = v.brand_id join capacity c on c.id = v.id cross join span
     left join mart.bookings m on m.venue_id = v.id and m.event_date between span.first and span.last
     group by v.brand_id, b.name, v.name, v.city, c.room_days
     order by (coalesce(sum(m.room_days) filter (where m.status in ('held', 'confirmed')), 0) / c.room_days) desc`,
    [weeks],
  );

export interface CrossBrand {
  currency: string;
  asked: string;
  hosted: string;
  askedId: string;
  hostedId: string;
  events: number;
  totalCents: number;
}

/** Events that one brand was asked for and another one hosts: money that used to leave the group. */
export const crossBrand = (tx: Tx) =>
  tx.query<CrossBrand>(
    `select m.currency, q.name as asked, h.name as hosted, q.id as "askedId", h.id as "hostedId", count(*)::int as events, sum(m.total_cents)::int as "totalCents"
     from mart.bookings m join brands q on q.id = m.asked_brand_id join brands h on h.id = m.brand_id
     where m.status = 'confirmed' and m.asked_brand_id <> m.brand_id
     group by m.currency, q.name, h.name, q.id, h.id order by sum(m.total_cents) desc`,
  );

export const accountStages = (tx: Tx) =>
  tx.query<{ name: string; stage: string; events: number; brandsUsed: number; nextEvent: string | null }>(
    `select a.name, m.stage, m.events, m.brands_used as "brandsUsed", m.next_event as "nextEvent"
     from mart.accounts m join accounts a on a.id = m.account_id
     order by array_position(array['multi-brand', 'active', 'quiet', 'new'], m.stage), m.events desc, a.name limit 12`,
  );

/** How often people had to change what the reader had found, field by field. */
export const readerInUse = (tx: Tx) =>
  tx.query<{ field: string; read: number; corrected: number }>(
    `with read as (
       select key as field, count(*)::int as n from enquiries, jsonb_object_keys(brief) as key group by key),
     fixed as (
       select field, count(distinct enquiry_id)::int as n from corrections group by field)
     select coalesce(r.field, f.field) as field, coalesce(r.n, 0) as read, coalesce(f.n, 0) as corrected
     from read r full join fixed f using (field) order by 3 desc, 1`,
  );
