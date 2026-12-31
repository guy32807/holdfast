import Link from "next/link";
import { notFound } from "next/navigation";
import { openProposals } from "../../../../modules/agents/proposals.ts";
import { bookingsForEnquiry } from "../../../../modules/bookings/bookings.ts";
import { DAY_PARTS, HOURS } from "../../../../modules/bookings/schedule.ts";
import { type Brief, CITIES, LAYOUTS, NEEDS, toRequest } from "../../../../modules/briefs/brief.ts";
import { getEnquiry } from "../../../../modules/briefs/enquiries.ts";
import { can } from "../../../../modules/identity/policy.ts";
import { searchRooms } from "../../../../modules/venues/search.ts";
import { inWorkspace } from "../../../../platform/db.ts";
import { Facts, Letter, Rooms } from "../../../../ui/enquiry.tsx";
import { ActionForm } from "../../../../ui/form.tsx";
import { Proposals } from "../../../../ui/proposals.tsx";
import { day, LAYOUT, NEED } from "../../../../ui/words.ts";
import { correct } from "../../../actions.ts";
import { teamSession } from "../../../session.ts";

function Correct({ id, brief }: { id: string; brief: Brief }) {
  const needs = new Set<string>(brief.needs?.value);
  return (
    <ActionForm action={correct} className="correct">
      <input type="hidden" name="id" value={id} />
      <div className="row">
        <label>
          Date
          <input type="date" name="date" defaultValue={brief.date?.value} />
        </label>
        <label>
          Guests
          <input type="number" name="guests" min={1} max={2000} defaultValue={brief.guests?.value} />
        </label>
        <label>
          City
          <select name="city" defaultValue={brief.city?.value ?? ""}>
            <option value="">Not said</option>
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>
          Time of day
          <select name="dayPart" defaultValue={brief.dayPart?.value ?? ""}>
            <option value="">Not said</option>
            {DAY_PARTS.map((p) => (
              <option key={p} value={p}>
                {HOURS[p].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Days
          <input type="number" name="days" min={1} max={5} defaultValue={brief.days?.value} />
        </label>
        <label>
          Layout
          <select name="layout" defaultValue={brief.layout?.value ?? ""}>
            <option value="">Not said</option>
            {LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {LAYOUT[l]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Budget
          <input type="number" name="budget" min={1} max={5000000} defaultValue={brief.budget?.value} />
        </label>
      </div>
      <fieldset className="needs">
        <legend>Needs</legend>
        {NEEDS.map((n) => (
          <label key={n}>
            <input type="checkbox" name={`need-${n}`} defaultChecked={needs.has(n)} />
            {NEED[n]}
          </label>
        ))}
      </fieldset>
      <button>Save corrections</button>
    </ActionForm>
  );
}

export default async function TeamEnquiry({ params }: { params: Promise<{ id: string }> }) {
  const { workspace, person } = await teamSession();
  const { id } = await params;
  const view = await inWorkspace(workspace, async (tx) => {
    const enquiry = await getEnquiry(tx, id);
    if (!enquiry) return null;
    const request = toRequest(enquiry.brief);
    return {
      enquiry,
      bookings: await bookingsForEnquiry(tx, id),
      proposals: await openProposals(tx, id),
      found: request && (await searchRooms(tx, request, enquiry.brandId)),
    };
  });
  if (!view) notFound();
  const { enquiry, bookings, proposals, found } = view;
  return (
    <div className="split">
      <section>
        <h1>{enquiry.account}</h1>
        <Letter enquiry={enquiry} />
        <h2>Brief</h2>
        <Facts enquiry={enquiry} />
        <p className="fine">
          Read by {enquiry.reader === "rules" ? "rules, without a model" : enquiry.reader}. Marked words are the proof for each fact.
        </p>
        {can(person, "brief.correct") && (
          <details key={JSON.stringify(enquiry.brief)}>
            <summary>Correct the brief</summary>
            <Correct id={enquiry.id} brief={enquiry.brief} />
          </details>
        )}
      </section>
      <section>
        {bookings.length > 0 && (
          <>
            <h2>Bookings</h2>
            <ul className="holds">
              {bookings.map((b) => (
                <li key={b.id} data-brand={b.hostBrand}>
                  <Link href={`/desk/bookings/${b.id}`}>
                    {b.room}, {day(b.eventDate, "short")}
                  </Link>
                  <span>{b.reference}</span>
                  <span>{b.status}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {proposals.length > 0 && (
          <>
            <h2>Suggested</h2>
            <Proposals list={proposals} canDecide={can(person, "proposal.decide")} linked={false} />
          </>
        )}
        <h2>Rooms in every house</h2>
        {found ? (
          <Rooms found={found} enquiry={enquiry} bookings={bookings} canHold={can(person, "hold.place")} />
        ) : (
          <p className="news">
            <strong>The brief isn't complete.</strong> Ask the client, then fill in the answer under "Correct the brief".
          </p>
        )}
      </section>
    </div>
  );
}
