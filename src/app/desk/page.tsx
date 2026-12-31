import Link from "next/link";
import { openProposals } from "../../modules/agents/proposals.ts";
import { openHolds } from "../../modules/bookings/bookings.ts";
import { questions } from "../../modules/briefs/brief.ts";
import { listEnquiries } from "../../modules/briefs/enquiries.ts";
import { can } from "../../modules/identity/policy.ts";
import { inWorkspace } from "../../platform/db.ts";
import { Proposals } from "../../ui/proposals.tsx";
import { Scroll } from "../../ui/scroll.tsx";
import { day, moment, say } from "../../ui/words.ts";
import { teamSession } from "../session.ts";

const STATUS = { new: "New", held: "Room held", confirmed: "Confirmed" };

export default async function Desk() {
  const { workspace, person } = await teamSession();
  const { enquiries, holds, proposals } = await inWorkspace(workspace, async (tx) => ({
    enquiries: await listEnquiries(tx),
    holds: await openHolds(tx),
    proposals: await openProposals(tx),
  }));
  const mine = person.role === "sales" ? holds.filter((h) => h.hostBrand === person.brand || h.askedBrand === person.brand) : holds;
  return (
    <div className="split wide-left">
      <section>
        <h1>Enquiries</h1>
        <Scroll label="Enquiries">
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Client</th>
                <th scope="col">Wrote to</th>
                <th scope="col">Asks for</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {enquiries.map((e) => {
                const open = questions(e.brief);
                return (
                  <tr key={e.id}>
                    <th scope="row">
                      <Link href={`/desk/enquiries/${e.id}`}>{e.account}</Link>
                    </th>
                    <td>
                      <span className="tag" data-brand={e.brandId}>
                        {e.brand}
                      </span>
                    </td>
                    <td>
                      {[say("date", e.brief), e.brief.guests && `${e.brief.guests.value} guests`, say("city", e.brief)]
                        .filter(Boolean)
                        .join(" · ") || "Still open"}
                    </td>
                    <td>
                      {e.status === "new" && open.length
                        ? `Ask for ${open.map((q) => (q.field === "guests" ? "group size" : q.field)).join(", ")}`
                        : STATUS[e.status]}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scroll>
      </section>
      <section>
        {proposals.length > 0 && (
          <>
            <h2>Suggestions to decide</h2>
            <Proposals list={proposals} canDecide={can(person, "proposal.decide")} />
          </>
        )}
        <h2>Holds that run out next</h2>
        {mine.length === 0 ? (
          <p>No open holds{person.role === "sales" ? " for your brand" : ""}.</p>
        ) : (
          <ul className="holds">
            {mine.slice(0, 8).map((h) => (
              <li key={h.id} data-brand={h.hostBrand}>
                <Link href={`/desk/bookings/${h.id}`}>
                  {h.room}, {day(h.eventDate, "short")}
                </Link>
                <span>{h.account}</span>
                <span className="fine">until {moment(h.holdExpiresAt as Date)} UTC</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
