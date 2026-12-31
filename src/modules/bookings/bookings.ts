import { randomInt } from "node:crypto";
import { isRoomTaken, one, type Tx } from "../../platform/db.ts";
import { DomainError } from "../../platform/errors.ts";
import type { Request } from "../briefs/brief.ts";
import { mustBeAllowed, type Person } from "../identity/policy.ts";
import { type EventType, record } from "../integrations/events.ts";
import { next, type Status, type Step } from "./lifecycle.ts";
import { price } from "./pricing.ts";
import { duringSql } from "./schedule.ts";

export const HOLD_HOURS = 48;

export interface Booking {
  id: string;
  reference: string;
  enquiryId: string | null;
  accountId: string;
  account: string;
  roomId: string;
  room: string;
  venue: string;
  city: string;
  hostBrand: string;
  hostBrandName: string;
  askedBrand: string;
  askedBrandName: string;
  eventDate: string;
  days: number;
  dayPart: "morning" | "afternoon" | "evening" | "full_day";
  guests: number;
  layout: string;
  roomCents: number;
  cateringCents: number;
  totalCents: number;
  paidCents: number;
  currency: string;
  status: Status;
  holdExpiresAt: Date | null;
}

const SELECT = `select k.id, k.reference, k.enquiry_id as "enquiryId", k.account_id as "accountId", a.name as account,
    k.room_id as "roomId", r.name as room, v.name as venue, v.city, v.brand_id as "hostBrand", h.name as "hostBrandName",
    k.asked_brand_id as "askedBrand", q.name as "askedBrandName", k.event_date as "eventDate", k.days, k.day_part as "dayPart",
    k.guests, k.layout, k.room_cents as "roomCents", k.catering_cents as "cateringCents", k.total_cents as "totalCents",
    k.paid_cents as "paidCents", k.currency, k.status, k.hold_expires_at as "holdExpiresAt"
  from bookings k join accounts a on a.id = k.account_id join rooms r on r.id = k.room_id
    join venues v on v.id = r.venue_id join brands h on h.id = v.brand_id join brands q on q.id = k.asked_brand_id`;

export const getBooking = (tx: Tx, id: string) => one(tx.query<Booking>(`${SELECT} where k.id = $1`, [id]));
export const bookingsForEnquiry = (tx: Tx, enquiry: string) =>
  tx.query<Booking>(`${SELECT} where k.enquiry_id = $1 order by k.created_at desc`, [enquiry]);
export const openHolds = (tx: Tx) =>
  tx.query<Booking>(`${SELECT} where k.status = 'held' and k.hold_expires_at > now() order by k.hold_expires_at limit 50`);

// No vowels, 0 or 1: it can't spell a word, and nobody mishears it on the phone.
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ23456789";
const newReference = () => `HF-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

/** Holds a room for a client. Two people may press the button at the same moment; PostgreSQL lets one through. */
export async function placeHold(
  tx: Tx,
  workspace: string,
  person: Person,
  input: { enquiryId: string; accountId: string; askedBrand: string; roomId: string; request: Request },
): Promise<Booking> {
  const { request } = input;
  mustBeAllowed(person, "hold.place");
  const room = await one(
    tx.query<{ dayRateCents: number; cateringCents: number; currency: string; timezone: string; seats: number }>(
      `select r.day_rate_cents as "dayRateCents", r.catering_cents as "cateringCents", v.currency, v.timezone,
         case $2 when 'theatre' then r.theatre when 'cabaret' then r.cabaret else r.standing end as seats
       from rooms r join venues v on v.id = r.venue_id where r.id = $1 and v.city = $3`,
      [input.roomId, request.layout, request.city],
    ),
  );
  if (!room) throw new DomainError("no_room", "That room isn't one of ours in this city.");
  if (room.seats < request.guests) throw new DomainError("too_small", `That room takes ${room.seats} people in this layout.`);

  // Pressing the button twice gives the same hold, not an error.
  const same = await one(
    tx.query<{ id: string }>(
      `select id from bookings where enquiry_id = $1 and room_id = $2 and event_date = $3
         and (status = 'confirmed' or (status = 'held' and hold_expires_at > now()))`,
      [input.enquiryId, input.roomId, request.date],
    ),
  );
  if (same) return (await getBooking(tx, same.id)) as Booking;

  const during = duringSql("$2", "$3", "$4", "$5");
  const expired = await tx.query<{ id: string }>(
    `select id from bookings where room_id = $1 and status = 'held' and hold_expires_at <= now() and during && ${during} for update`,
    [input.roomId, request.date, request.days, request.dayPart, room.timezone],
  );
  for (const { id } of expired) await move(tx, workspace, id, "expire", "clock");

  const cost = price({ ...request, ...room, catering: request.needs.includes("catering") });
  try {
    const row = await one(
      tx.query<{ id: string }>(
        `insert into bookings (workspace_id, reference, enquiry_id, account_id, room_id, asked_brand_id, event_date, days, day_part,
           during, guests, layout, room_cents, catering_cents, currency, status, hold_expires_at)
         values ($1, $6, $7, $8, $9, $10, $2, $3, $4, ${during}, $11, $12, $13, $14, $15, 'held', now() + make_interval(hours => $16))
         returning id`,
        [
          workspace,
          request.date,
          request.days,
          request.dayPart,
          room.timezone,
          newReference(),
          input.enquiryId,
          input.accountId,
          input.roomId,
          input.askedBrand,
          request.guests,
          request.layout,
          cost.roomCents,
          cost.cateringCents,
          room.currency,
          HOLD_HOURS,
        ],
      ),
    );
    const id = (row as { id: string }).id;
    await record(tx, workspace, "booking.held", id, person.name);
    return (await getBooking(tx, id)) as Booking;
  } catch (error) {
    if (isRoomTaken(error)) throw new DomainError("room_taken", "Someone else has just taken this room. Here is what's still free.");
    throw error;
  }
}

const EVENTS: Record<Step, EventType> = {
  confirm: "booking.confirmed",
  release: "booking.released",
  expire: "booking.released",
  cancel: "booking.cancelled",
};

async function move(tx: Tx, workspace: string, id: string, step: Step, actor: string): Promise<void> {
  const row = await one(
    tx.query<{ status: Status; expired: boolean }>(
      "select status, coalesce(hold_expires_at <= now(), false) as expired from bookings where id = $1 for update",
      [id],
    ),
  );
  if (!row) throw new DomainError("not_found", "That booking doesn't exist.");
  const status = next(row.status, step);
  if (step === "confirm" && row.expired) throw new DomainError("hold_expired", "This hold has run out. Hold the room again first.");
  await tx.query("update bookings set status = $2, hold_expires_at = null, updated_at = now() where id = $1", [id, status]);
  await record(tx, workspace, EVENTS[step], id, actor, step === "expire" ? { reason: "The hold ran out" } : {});
}

const ACTIONS = { confirm: "booking.confirm", release: "hold.release", cancel: "booking.cancel" } as const;

export async function changeBooking(tx: Tx, workspace: string, person: Person, id: string, step: keyof typeof ACTIONS): Promise<void> {
  const booking = await getBooking(tx, id);
  if (!booking) throw new DomainError("not_found", "That booking doesn't exist.");
  mustBeAllowed(person, ACTIONS[step], booking);
  await move(tx, workspace, id, step, person.name);
}

/** Run by the clock, for every workspace. */
export async function releaseExpired(tx: Tx): Promise<number> {
  const rows = await tx.query<{ id: string; workspace: string }>(
    `select id, workspace_id as workspace from bookings where status = 'held' and hold_expires_at <= now()
     order by hold_expires_at limit 200 for update skip locked`,
  );
  for (const { id, workspace } of rows) await move(tx, workspace, id, "expire", "clock");
  return rows.length;
}

export interface HistoryEntry {
  id: string;
  type: string;
  actor: string;
  at: Date;
  data: { reason?: string };
  deliveries: { id: number; destination: string; status: string; attempts: number; error: string | null }[];
}

export const history = (tx: Tx, subject: string) =>
  tx.query<HistoryEntry>(
    `select e.id, e.type, e.actor, e.at, e.data, coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'destination', d.destination,
         'status', d.status, 'attempts', d.attempts, 'error', d.last_error) order by d.destination) filter (where d.id is not null), '[]') as deliveries
     from events e left join deliveries d on d.event_id = e.id
     where e.subject_id = $1 group by e.id order by e.id`,
    [subject],
  );
