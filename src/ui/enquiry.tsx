import { hold } from "../app/actions.ts";
import type { Booking } from "../modules/bookings/bookings.ts";
import { money } from "../modules/bookings/pricing.ts";
import { FIELD_NAMES, questions } from "../modules/briefs/brief.ts";
import { type Enquiry, LABELS } from "../modules/briefs/enquiries.ts";
import type { Match } from "../modules/venues/match.ts";
import { ActionForm } from "./form.tsx";
import { highlight } from "./highlight.ts";
import { day, say } from "./words.ts";

export function Letter({ enquiry }: { enquiry: Enquiry }) {
  return (
    <blockquote className="letter">
      <p>
        {highlight(enquiry.body, enquiry.brief).map((piece, i) =>
          piece.field ? (
            <mark key={i} title={LABELS[piece.field]}>
              {piece.text}
            </mark>
          ) : (
            <span key={i}>{piece.text}</span>
          ),
        )}
      </p>
      <footer>
        {enquiry.contact}, {enquiry.account}, to {enquiry.brand}
      </footer>
    </blockquote>
  );
}

export function Facts({ enquiry }: { enquiry: Enquiry }) {
  const open = new Map(questions(enquiry.brief).map((q) => [q.field, q.question]));
  return (
    <dl className="facts">
      {FIELD_NAMES.map((field) => {
        const value = say(field, enquiry.brief);
        if (!value && !open.has(field)) return null;
        return (
          <div key={field} data-open={!value || undefined}>
            <dt>{LABELS[field]}</dt>
            <dd>
              {value ?? open.get(field)}
              {enquiry.brief[field]?.from === "person" && <small> corrected by the team</small>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function RoomCard({ match, enquiry, canHold }: { match: Match; enquiry: string; canHold: boolean }) {
  const { room } = match;
  return (
    <li className="room" data-brand={room.brandId} data-taken={room.taken || undefined}>
      <div>
        <p className="house">{room.brand}</p>
        <h3>{room.name}</h3>
        <p>
          {room.venue}, {room.city}
        </p>
      </div>
      <ul className="why">
        {match.reasons.map((r) => (
          <li key={r} data-good>
            {r}
          </li>
        ))}
        {match.gaps.map((g) => (
          <li key={g}>{g}</li>
        ))}
      </ul>
      <div className="offer">
        <p className="price">{money(match.totalCents, room.currency)}</p>
        <p className="fine">
          {match.cateringCents
            ? `${money(match.roomCents, room.currency)} room, ${money(match.cateringCents, room.currency)} catering`
            : "Room only"}
          , before tax
        </p>
        {room.taken ? (
          <p>
            Taken.{" "}
            {room.otherDates.length ? `Free on ${room.otherDates.map((d) => day(d, "short")).join(" · ")}` : "No free day that week."}
          </p>
        ) : (
          canHold && (
            <ActionForm action={hold}>
              <input type="hidden" name="enquiry" value={enquiry} />
              <input type="hidden" name="room" value={room.id} />
              <button className="main" aria-label={`Hold ${room.name} for 48 hours`}>
                Hold for 48 hours
              </button>
            </ActionForm>
          )
        )}
      </div>
    </li>
  );
}

export function Rooms({
  found,
  enquiry,
  bookings,
  canHold,
}: {
  found: { free: Match[]; taken: Match[]; tooSmall: number };
  enquiry: Enquiry;
  bookings: Booking[];
  canHold: boolean;
}) {
  const own = found.taken.filter((m) => !m.sisterBrand);
  const ownFree = found.free.some((m) => !m.sisterBrand);
  const held = new Set(bookings.filter((b) => b.status === "held" || b.status === "confirmed").map((b) => b.roomId));
  const free = found.free.filter((m) => !held.has(m.room.id)).slice(0, 4);
  const taken = found.taken.filter((m) => !held.has(m.room.id)).slice(0, 3);
  return (
    <>
      {!ownFree && own.length > 0 && free.length > 0 && (
        <p className="news">
          <strong>{enquiry.brand} is full that day.</strong> {free.length === 1 ? "A sister house has" : "Its sister houses have"} room for
          you.
        </p>
      )}
      {free.length === 0 && held.size === 0 && (
        <p className="news">
          <strong>No room is free then.</strong> These would fit on another day.
        </p>
      )}
      <ul className="rooms">
        {free.map((m) => (
          <RoomCard key={m.room.id} match={m} enquiry={enquiry.id} canHold={canHold} />
        ))}
      </ul>
      {taken.length > 0 && (
        <details open={free.length === 0}>
          <summary>
            {taken.length} more would fit, but {taken.length === 1 ? "is" : "are"} taken
          </summary>
          <ul className="rooms">
            {taken.map((m) => (
              <RoomCard key={m.room.id} match={m} enquiry={enquiry.id} canHold={false} />
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
