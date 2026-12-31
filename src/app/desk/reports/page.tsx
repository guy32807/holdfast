import { money } from "../../../modules/bookings/pricing.ts";
import { lastRun } from "../../../modules/insights/pipeline.ts";
import { accountStages, crossBrand, occupancy } from "../../../modules/insights/reports.ts";
import { inWorkspace } from "../../../platform/db.ts";
import { ActionForm } from "../../../ui/form.tsx";
import { Scroll } from "../../../ui/scroll.tsx";
import { day, moment } from "../../../ui/words.ts";
import { refreshNumbers } from "../../actions.ts";
import { teamSession } from "../../session.ts";

const WEEKS = 8;
const STAGE: Record<string, string> = { "multi-brand": "Uses several brands", active: "Active", quiet: "Quiet", new: "New" };

export default async function Reports() {
  const { workspace } = await teamSession();
  const view = await inWorkspace(workspace, async (tx) => ({
    run: await lastRun(tx),
    use: await occupancy(tx, WEEKS),
    won: await crossBrand(tx),
    accounts: await accountStages(tx),
  }));
  const { run, use, won, accounts } = view;
  return (
    <>
      <div className="heading">
        <h1>Reports</h1>
        <ActionForm action={refreshNumbers}>
          <button className="main">Refresh the numbers</button>
        </ActionForm>
      </div>
      {!run ? (
        <p className="news">
          <strong>The warehouse is empty.</strong> Press "Refresh the numbers" to load it for the first time.
        </p>
      ) : (
        <>
          <p className="fine">
            Loaded {moment(run.at as Date)} UTC, {run.rowsChanged} changed {run.rowsChanged === 1 ? "row" : "rows"}. Checks:{" "}
            {Object.entries(run.checks)
              .map(([name, wrong]) => `${name} (${wrong ? `${wrong} wrong` : "yes"})`)
              .join(", ")}
            .
          </p>
          <section>
            <h2>How full each venue is, next {WEEKS} weeks</h2>
            <p className="legend">
              <span className="slot" data-state="booked" /> confirmed <span className="slot" data-state="pale" /> held, as a share of
              weekday room-days
            </p>
            <table className="bars">
              <thead className="sr">
                <tr>
                  <th>Venue</th>
                  <th>Share</th>
                  <th>Room-days</th>
                </tr>
              </thead>
              <tbody>
                {use.map((v) => {
                  const sold = (100 * v.soldDays) / v.roomDays;
                  const held = (100 * v.heldDays) / v.roomDays;
                  return (
                    <tr key={v.venue} data-brand={v.brandId}>
                      <th scope="row">
                        {v.venue}
                        <small>
                          {v.brand}, {v.city}
                        </small>
                      </th>
                      <td className="bar">
                        <svg aria-hidden="true" width="100%" height="18">
                          <rect className="rail" width="100%" height="18" rx="3" />
                          <rect className="held" x={`${sold}%`} width={`${held}%`} height="18" />
                          <rect className="sold" width={`${sold}%`} height="18" rx="3" />
                        </svg>
                      </td>
                      <td>
                        {Math.round(sold + held)}%
                        <small>
                          {v.soldDays} confirmed, {v.heldDays} held of {v.roomDays}
                        </small>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
          <section>
            <h2>Kept in the group</h2>
            {won.length === 0 ? (
              <p>
                No event has moved to a sister brand yet. Hold a sister brand's room for a client, confirm it as that brand, and refresh.
              </p>
            ) : (
              <Scroll label="Kept in the group">
                <table className="list">
                  <thead>
                    <tr>
                      <th scope="col">Client wrote to</th>
                      <th scope="col">Hosted by</th>
                      <th scope="col">Events</th>
                      <th scope="col">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {won.map((w) => (
                      <tr key={`${w.asked}${w.hosted}${w.currency}`}>
                        <td>
                          <span className="tag" data-brand={w.askedId}>
                            {w.asked}
                          </span>
                        </td>
                        <td>
                          <span className="tag" data-brand={w.hostedId}>
                            {w.hosted}
                          </span>
                        </td>
                        <td>{w.events}</td>
                        <td>{money(w.totalCents, w.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Scroll>
            )}
          </section>
          <section>
            <h2>Accounts</h2>
            <p>These stages also go back to Salesforce, but only when one has changed.</p>
            <Scroll label="Accounts">
              <table className="list">
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Stage</th>
                    <th scope="col">Events</th>
                    <th scope="col">Brands</th>
                    <th scope="col">Next event</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.name}>
                      <th scope="row">{a.name}</th>
                      <td>{STAGE[a.stage]}</td>
                      <td>{a.events}</td>
                      <td>{a.brandsUsed}</td>
                      <td>{a.nextEvent ? day(a.nextEvent) : "none"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Scroll>
          </section>
        </>
      )}
    </>
  );
}
