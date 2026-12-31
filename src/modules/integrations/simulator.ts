import { inWorkspace, one } from "../../platform/db.ts";
import type { Connection } from "./adapters.ts";
import type { Destination } from "./events.ts";

const PATHS: Record<Destination, RegExp> = {
  salesforce: /^\/services\/data\/v[\d.]+\/sobjects\/(\w+)\/Holdfast_Id__c\/([\w-]+)$/,
  netsuite: /^\/services\/rest\/record\/v1\/(\w+)\/eid:([\w-]+)$/,
};
const WRITES: Record<Destination, string> = { salesforce: "PATCH", netsuite: "PUT" };

/**
 * Stands in for Salesforce or NetSuite. It answers with their status codes, refuses a request without a pass,
 * keeps the records, and can be "down". It is a `fetch`, so the adapters can't tell the difference.
 */
export function simulatorFetch(workspace: string, system: Destination): typeof fetch {
  return async (input, init) => {
    const request = new Request(input, init);
    const path = decodeURIComponent(new URL(request.url).pathname);
    const [, type, id] = path.match(PATHS[system]) ?? [];
    if (request.headers.get("authorization") !== "Bearer simulated") return new Response(null, { status: 401 });
    return inWorkspace(workspace, async (tx) => {
      if (await one(tx.query("select 1 from sim.outages where system = $1", [system]))) return new Response(null, { status: 503 });
      if (!type || !id) return new Response(null, { status: 404 });
      if (request.method === "GET") {
        const row = await one(
          tx.query<{ body: object }>("select body from sim.records where system = $1 and type = $2 and external_id = $3", [
            system,
            type,
            id,
          ]),
        );
        return row ? Response.json(row.body) : new Response(null, { status: 404 });
      }
      if (request.method !== WRITES[system]) return new Response(null, { status: 405 });
      const row = await one(
        tx.query<{ writes: number }>(
          `insert into sim.records (workspace_id, system, type, external_id, body) values ($1, $2, $3, $4, $5)
           on conflict (workspace_id, system, type, external_id)
           do update set body = sim.records.body || excluded.body, writes = sim.records.writes + 1, updated_at = now()
           returning writes`,
          [workspace, system, type, id, await request.text()],
        ),
      );
      if (system === "netsuite") return new Response(null, { status: 204 });
      const created = row?.writes === 1;
      return Response.json({ id, success: true, errors: [], created }, { status: created ? 201 : 200 });
    });
  };
}

/** The one place to change when the real systems take over: their address, their token, the real fetch. */
export function connect(workspace: string, system: Destination): Connection {
  return { baseUrl: `https://${system}.simulated`, token: async () => "simulated", fetch: simulatorFetch(workspace, system) };
}
