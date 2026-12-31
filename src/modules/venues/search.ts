import type { Tx } from "../../platform/db.ts";
import { duringSql } from "../bookings/schedule.ts";
import type { Request } from "../briefs/brief.ts";
import { type Candidate, type Match, rank } from "./match.ts";

const ROOM = `r.id, r.name, v.name as venue, v.city, v.currency, v.brand_id as "brandId", b.name as brand,
  r.theatre, r.cabaret, r.standing, r.day_rate_cents as "dayRateCents", r.catering_cents as "cateringCents", r.features`;

/** A hold that has run out no longer blocks the room, even before the clean-up job has seen it. */
export const BLOCKS = "(k.status = 'confirmed' or (k.status = 'held' and k.hold_expires_at > now()))";

export async function searchRooms(
  tx: Tx,
  request: Request,
  askedBrand: string,
): Promise<{ free: Match[]; taken: Match[]; tooSmall: number }> {
  const candidates = await tx.query<Candidate>(
    `with rooms_in_city as (
       select ${ROOM}, v.timezone, ${duringSql("$1", "$2", "$3", "v.timezone")} as slot
       from rooms r join venues v on v.id = r.venue_id join brands b on b.id = v.brand_id
       where v.city = $4
     ), checked as (
       select c.*, exists (
         select from bookings k where k.room_id = c.id and k.during && c.slot and ${BLOCKS}
       ) as taken
       from rooms_in_city c
     )
     select c.*, case when not taken then '{}'::text[] else array(
       select d.day::date::text
       from generate_series($1::date - 7, $1::date + 7, interval '1 day') as d(day)
       where d.day::date > current_date and not exists (
         select from bookings k where k.room_id = c.id and ${BLOCKS}
           and k.during && ${duringSql("d.day", "$2", "$3", "c.timezone")})
       order by abs(d.day::date - $1::date), d.day limit 3
     ) end as "otherDates"
     from checked c`,
    [request.date, request.days, request.dayPart, request.city],
  );
  return rank(candidates, request, askedBrand);
}

export interface DayCell {
  roomId: string;
  room: string;
  venue: string;
  brandId: string;
  brand: string;
  city: string;
  day: string;
  bookings: { id: string; reference: string; status: "held" | "confirmed"; part: string; account: string }[];
}

/** One row per room and day, with what stands in it. */
export async function calendar(tx: Tx, from: string, days: number): Promise<DayCell[]> {
  return tx.query<DayCell>(
    `select r.id as "roomId", r.name as room, v.name as venue, v.brand_id as "brandId", b.name as brand, v.city, d.day::date::text as day,
       coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'reference', k.reference, 'status', k.status, 'part', k.day_part, 'account', a.name)
         order by k.during) filter (where k.id is not null), '[]') as bookings
     from rooms r join venues v on v.id = r.venue_id join brands b on b.id = v.brand_id
     cross join generate_series($1::date, $1::date + ($2::int - 1), interval '1 day') as d(day)
     left join bookings k on k.room_id = r.id and ${BLOCKS}
       and d.day::date between k.event_date and k.event_date + k.days - 1
     left join accounts a on a.id = k.account_id
     group by r.id, r.name, v.name, v.brand_id, b.name, v.city, d.day
     order by v.city desc, v.brand_id, r.theatre desc, d.day`,
    [from, days],
  );
}
