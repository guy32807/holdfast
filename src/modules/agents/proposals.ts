import { one, type Tx } from "../../platform/db.ts";
import { DomainError } from "../../platform/errors.ts";
import { type Booking, placeHold } from "../bookings/bookings.ts";
import { toRequest } from "../briefs/brief.ts";
import { getEnquiry } from "../briefs/enquiries.ts";
import { mustBeAllowed, type Person } from "../identity/policy.ts";
import { searchRooms } from "../venues/search.ts";

export interface Proposal {
  id: string;
  enquiryId: string;
  account: string;
  roomId: string;
  room: string;
  venue: string;
  brandId: string;
  reason: string;
  proposedBy: string;
}

export const openProposals = (tx: Tx, enquiryId?: string) =>
  tx.query<Proposal>(
    `select p.id, p.enquiry_id as "enquiryId", a.name as account, p.room_id as "roomId", r.name as room, v.name as venue,
       v.brand_id as "brandId", p.reason, p.proposed_by as "proposedBy"
     from proposals p join enquiries e on e.id = p.enquiry_id join accounts a on a.id = e.account_id
       join rooms r on r.id = p.room_id join venues v on v.id = r.venue_id
     where p.status = 'open' and ($1::uuid is null or p.enquiry_id = $1) order by p.created_at limit 50`,
    [enquiryId ?? null],
  );

/** An agent's suggestion changes nothing in the calendar. It has to name a room that fits and is free. */
export async function propose(
  tx: Tx,
  workspace: string,
  person: Person,
  input: { enquiryId: string; roomId: string; reason: string },
): Promise<string> {
  mustBeAllowed(person, "proposal.make");
  const enquiry = await getEnquiry(tx, input.enquiryId);
  if (!enquiry) throw new DomainError("not_found", "There is no enquiry with this id.");
  const request = toRequest(enquiry.brief);
  if (!request) throw new DomainError("incomplete", "The brief lacks a date, a city or a number of guests. Ask the client first.");
  const { free } = await searchRooms(tx, request, enquiry.brandId);
  if (!free.some((m) => m.room.id === input.roomId))
    throw new DomainError("no_fit", "This room is too small, taken or in another city. Use find_rooms.");
  const row = await one(
    tx.query<{ id: string }>(
      `insert into proposals (workspace_id, enquiry_id, room_id, reason, proposed_by) values ($1, $2, $3, $4, $5)
     on conflict (workspace_id, enquiry_id, room_id) where status = 'open' do update set reason = excluded.reason returning id`,
      [workspace, input.enquiryId, input.roomId, input.reason, person.name],
    ),
  );
  return (row as { id: string }).id;
}

/** A person decides. The hold is then theirs, with their name and their permissions. */
export async function decide(tx: Tx, workspace: string, person: Person, id: string, accept: boolean): Promise<Booking | null> {
  mustBeAllowed(person, "proposal.decide");
  const proposal = await one(
    tx.query<{ enquiryId: string; roomId: string }>(
      `update proposals set status = $2, decided_by = $3 where id = $1 and status = 'open' returning enquiry_id as "enquiryId", room_id as "roomId"`,
      [id, accept ? "accepted" : "declined", person.name],
    ),
  );
  if (!proposal) throw new DomainError("decided", "Someone has already decided on this suggestion.");
  if (!accept) return null;
  const enquiry = await getEnquiry(tx, proposal.enquiryId);
  const request = enquiry && toRequest(enquiry.brief);
  if (!request) throw new DomainError("incomplete", "The brief has changed since. Look for a room again.");
  return placeHold(tx, workspace, person, {
    enquiryId: enquiry.id,
    accountId: enquiry.accountId,
    askedBrand: enquiry.brandId,
    roomId: proposal.roomId,
    request,
  });
}
