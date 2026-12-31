import Link from "next/link";
import { can } from "../../../modules/identity/policy.ts";
import { recentMessages, systems } from "../../../modules/integrations/status.ts";
import { inWorkspace } from "../../../platform/db.ts";
import { CompareBooks, RepairAll } from "../../../ui/differences.tsx";
import { ActionForm } from "../../../ui/form.tsx";
import { Scroll } from "../../../ui/scroll.tsx";
import { EVENT, moment, SYSTEM } from "../../../ui/words.ts";
import { changeByHand, retry, setOutage } from "../../actions.ts";
import { teamSession } from "../../session.ts";

export default async function Sync() {
  const { workspace, person } = await teamSession();
  const { list, messages } = await inWorkspace(workspace, async (tx) => ({ list: await systems(tx), messages: await recentMessages(tx) }));
  const manage = can(person, "sync.manage");
  const orders = messages.filter((m) => m.destination === "netsuite" && m.bookingId && m.status === "delivered");
  const unique = [...new Map(orders.map((m) => [m.bookingId, { id: m.bookingId as string, reference: m.about ?? "" }])).values()];
  return (
    <>
      <h1>Connected systems</h1>
      <p className="lead">
        Every change is saved together with the messages about it, then sent. If a system is down, the booking still stands and its message
        waits. In this demo both systems are simulated.
      </p>
      {!manage && (
        <p className="news">Finance and Operations can switch systems off, retry and compare. Change person at the top to try it.</p>
      )}
      <div className="systems">
        {list.map((s) => (
          <section key={s.system} className="panel">
            <h2>{SYSTEM[s.system]}</h2>
            <p>
              <span className="light" data-sync={s.down ? "stuck" : "delivered"}>
                {s.down ? "Down" : "Working"}
              </span>
            </p>
            <p>
              {s.delivered} sent · {s.waiting} waiting · {s.stuck} stuck · {s.records} records there
            </p>
            {manage && (
              <ActionForm action={setOutage}>
                <input type="hidden" name="system" value={s.system} />
                <input type="hidden" name="down" value={s.down ? "no" : "yes"} />
                <button>{s.down ? "Bring it back" : "Take it down"}</button>
              </ActionForm>
            )}
          </section>
        ))}
        {manage && (
          <section className="panel">
            <h2>Do both sides agree?</h2>
            <p>Someone may change an order in NetSuite by hand. Only a comparison finds that.</p>
            <CompareBooks />
            <ActionForm action={changeByHand}>
              <button>Change an order by hand</button>
            </ActionForm>
            <RepairAll bookings={unique} />
          </section>
        )}
      </div>
      <div className="heading">
        <h2>Messages</h2>
        {manage && messages.some((m) => m.status !== "delivered") && (
          <ActionForm action={retry}>
            <button>Retry now</button>
          </ActionForm>
        )}
      </div>
      {messages.length === 0 ? (
        <p>None yet. Hold a room, and Salesforce will hear about it.</p>
      ) : (
        <Scroll label="Messages">
          <table className="list">
            <thead>
              <tr>
                <th scope="col">About</th>
                <th scope="col">What</th>
                <th scope="col">To</th>
                <th scope="col">State</th>
                <th scope="col">When (UTC)</th>
              </tr>
            </thead>
            <tbody>
              {messages.map((m) => (
                <tr key={m.id}>
                  <th scope="row">{m.bookingId ? <Link href={`/desk/bookings/${m.bookingId}`}>{m.about}</Link> : m.about}</th>
                  <td>{EVENT[m.type] ?? m.type}</td>
                  <td>{SYSTEM[m.destination]}</td>
                  <td>
                    <span data-sync={m.status}>{m.status}</span>
                    {m.error && ` · ${m.error} · attempt ${m.attempts}`}
                  </td>
                  <td>{moment(m.at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Scroll>
      )}
    </>
  );
}
