import { can } from "../../../modules/identity/policy.ts";
import { AgentPass } from "../../../ui/agent-pass.tsx";
import { teamSession } from "../../session.ts";

const TOOLS = [
  ["list_enquiries", "What has come in, and what is still missing"],
  ["get_enquiry", "One brief, with the client's words marked as untrusted"],
  ["find_rooms", "Free rooms in every brand for a date and group size"],
  ["rooms_for_enquiry", "The same search, from a brief"],
  ["propose_hold", "Suggest a room. A person decides"],
] as const;

export default async function Agents() {
  const { person } = await teamSession();
  return (
    <div className="split">
      <section>
        <h1>AI agents</h1>
        <p className="lead">
          Connect Claude Code or another MCP client to this copy of the demo. An agent can look things up and suggest a hold. It can't hold,
          confirm or cancel.
        </p>
        {can(person, "agent.connect") ? (
          <AgentPass />
        ) : (
          <p className="news">Sales and Operations can create a pass. Change person at the top to try it.</p>
        )}
        <h2>Then ask it</h2>
        <blockquote className="letter">
          <p>
            Look at the new enquiries in Holdfast. Suggest the best room for each one that is complete, and tell me what to ask the others.
          </p>
        </blockquote>
        <p>Its suggestions appear on the Enquiries page, where you accept or decline them.</p>
      </section>
      <section>
        <h2>What it can use</h2>
        <dl className="facts">
          {TOOLS.map(([name, about]) => (
            <div key={name}>
              <dt>
                <code>{name}</code>
              </dt>
              <dd>{about}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
