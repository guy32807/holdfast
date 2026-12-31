import model from "../../../../evals/results/llama3.score.json" with { type: "json" };
import rules from "../../../../evals/results/rules.score.json" with { type: "json" };
import { FIELD_NAMES, type Field } from "../../../modules/briefs/brief.ts";
import { LABELS } from "../../../modules/briefs/enquiries.ts";
import { chosenReader } from "../../../modules/briefs/read.ts";
import { readerInUse } from "../../../modules/insights/reports.ts";
import { inWorkspace } from "../../../platform/db.ts";
import { Scroll } from "../../../ui/scroll.tsx";
import { teamSession } from "../../session.ts";

const KINDS: Record<string, string> = {
  plain: "Said the usual way",
  indirect: "Needs understanding",
  gaps: "Facts left out",
  traps: "Misleading numbers and orders",
};

export default async function Quality() {
  const { workspace } = await teamSession();
  const used = await inWorkspace(workspace, readerInUse);
  const readers = [rules, model];
  return (
    <>
      <h1>Reading quality</h1>
      <p className="lead">
        Software reads each enquiry into a brief. This page shows whether it does its job: first on {rules.cases} test enquiries with known
        answers, then on the enquiries of this desk.
      </p>
      <section>
        <h2>On {rules.cases} test enquiries</h2>
        <Scroll label="Scores of each reader">
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Reader</th>
                <th scope="col">Date, city and size all right</th>
                <th scope="col">Facts right</th>
                <th scope="col">Facts wrong</th>
                <th scope="col">Facts missed</th>
                <th scope="col">Typical time</th>
              </tr>
            </thead>
            <tbody>
              {readers.map((r) => (
                <tr key={r.reader}>
                  <th scope="row">{r.reader === "rules" ? "Rules, no model" : r.reader}</th>
                  <td>
                    {r.ready} of {r.cases}
                  </td>
                  <td>{r.total.right}</td>
                  <td>{r.total.wrong}</td>
                  <td>{r.total.missed}</td>
                  <td>{r.medianMs < 1000 ? "under 1 s" : `${Math.round(r.medianMs / 1000)} s`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
        <p>
          A wrong fact costs more than a missed one: we ask about a missing date, but we'd offer a room on a wrong one. So a fact only
          counts if the reader can point to the client's own words. Without that check, {model.reader} would have stated{" "}
          {model.withoutCheck.wrong} wrong facts instead of {model.total.wrong}. It's a small model, and it ran on a laptop.
        </p>
        <h3>Where they differ</h3>
        <Scroll label="Scores by kind of enquiry">
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Kind of enquiry</th>
                {readers.map((r) => (
                  <th key={r.reader} scope="col">
                    {r.reader === "rules" ? "Rules" : r.reader}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(KINDS) as (keyof typeof rules.kinds & string)[]).map((k) => (
                <tr key={k}>
                  <th scope="row">{KINDS[k]}</th>
                  {readers.map((r) => (
                    <td key={r.reader}>
                      {r.kinds[k].ready} of {r.kinds[k].cases}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      </section>
      <section>
        <h2>On this desk</h2>
        <p>
          Enquiries here are read by {chosenReader().name === "rules" ? "the rules" : chosenReader().name}. When someone corrects a brief,
          that counts against the reader.
        </p>
        <Scroll label="Corrections">
          <table className="list">
            <thead>
              <tr>
                <th scope="col">Fact</th>
                <th scope="col">Enquiries that have it</th>
                <th scope="col">Corrected by a person</th>
              </tr>
            </thead>
            <tbody>
              {FIELD_NAMES.map((f: Field) => {
                const row = used.find((u) => u.field === f);
                return (
                  <tr key={f}>
                    <th scope="row">{LABELS[f]}</th>
                    <td>{row?.read ?? 0}</td>
                    <td>{row?.corrected ?? 0}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Scroll>
      </section>
    </>
  );
}
