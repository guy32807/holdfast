import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { serveMcp } from "../src/modules/agents/mcp.ts";
import { signAgentToken, signSession } from "../src/modules/identity/tokens.ts";
import { openWorkspace } from "../src/modules/identity/workspace.ts";
import { asSystem } from "../src/platform/db.ts";
import { freshDatabase } from "./setup.ts";

const db = freshDatabase();

/** A real MCP client that speaks to our route without a network. */
async function connect(token: string): Promise<Client> {
  const client = new Client({ name: "test", version: "1" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://app.test/api/mcp"), {
      fetch: (url, init) => {
        const headers = new Headers(init?.headers);
        headers.set("authorization", `Bearer ${token}`);
        return serveMcp(new Request(url, { ...init, headers }));
      },
    }),
  );
  return client;
}
// biome-ignore lint/suspicious/noExplicitAny: each tool answers in its own shape
async function call(client: Client, name: string, args: object = {}): Promise<{ failed: boolean; data: any }> {
  const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
  const [first] = result.content as { text: string }[];
  const text = first?.text ?? "null";
  return { failed: Boolean(result.isError), data: text.startsWith("{") || text.startsWith("[") ? JSON.parse(text) : text };
}

describe("an agent", () => {
  it("needs a pass made for agents", async () => {
    const ask = (token: string) =>
      serveMcp(new Request("https://app.test/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token}` } }));
    expect((await ask("nonsense")).status).toBe(401);
    expect((await ask(await signSession(db.workspace(), "sam"))).status).toBe(401);
  });

  it("reads enquiries, finds a room and suggests it, and nothing gets booked", async () => {
    const client = await connect(await signAgentToken(db.workspace()));
    const tools = (await client.listTools()).tools;
    expect(tools.map((t) => t.name).sort()).toEqual(["find_rooms", "get_enquiry", "list_enquiries", "propose_hold", "rooms_for_enquiry"]);
    expect(tools.filter((t) => !t.annotations?.readOnlyHint).map((t) => t.name)).toEqual(["propose_hold"]);

    const { data: enquiries } = await call(client, "list_enquiries", { status: "new" });
    const summit = enquiries.find((e: { client: string }) => e.client === "Tessellate");
    const { data: detail } = await call(client, "get_enquiry", { enquiryId: summit.enquiryId });
    expect(detail.facts).toMatchObject({ guests: 110, city: "New York" });
    expect(detail.untrustedClientText).toContain("engineering summit");

    const { data: rooms } = await call(client, "rooms_for_enquiry", { enquiryId: summit.enquiryId });
    expect(rooms.free[0]).toMatchObject({ roomId: "pearl-lecture", sisterBrand: true });
    expect(rooms.taken[0].freeOn.length).toBeGreaterThan(0);

    const before = await asSystem((tx) => tx.query("select count(*) as n from bookings"));
    const proposal = { enquiryId: summit.enquiryId, roomId: "pearl-lecture", reason: "Right size, step-free and within budget." };
    const { data: first } = await call(client, "propose_hold", proposal);
    const { data: second } = await call(client, "propose_hold", proposal);
    expect(second.proposalId).toBe(first.proposalId); // a repeated call makes no second suggestion
    expect(await asSystem((tx) => tx.query("select count(*) as n from bookings"))).toEqual(before);
    await client.close();
  });

  it("gets an answer it can act on when something is missing or wrong", async () => {
    const client = await connect(await signAgentToken(db.workspace()));
    const { data: enquiries } = await call(client, "list_enquiries");
    const school = enquiries.find((e: { client: string }) => e.client === "Larkfield Schools");
    expect(school.missing).toEqual(["date", "guests", "city"]);
    const incomplete = await call(client, "rooms_for_enquiry", { enquiryId: school.enquiryId });
    expect(incomplete).toMatchObject({ failed: true, data: { error: expect.stringContaining("Which date do you have in mind?") } });
    const wrong = await call(client, "find_rooms", { date: "2027-02-31", city: "London", guests: 10, askedBrand: "linden" });
    expect(wrong.failed).toBe(true);
    const found = await call(client, "find_rooms", { date: "2032-02-10", city: "London", guests: 100, askedBrand: "linden", budget: 5000 });
    expect(found.data.free.length).toBeGreaterThan(0);
    await client.close();
  });

  it("can't reach another visitor's enquiry", async () => {
    const client = await connect(await signAgentToken(db.workspace()));
    const other = await openWorkspace();
    const [row] = await asSystem((tx) => tx.query<{ id: string }>("select id from enquiries where workspace_id = $1 limit 1", [other]));
    expect(await call(client, "get_enquiry", { enquiryId: row?.id })).toMatchObject({
      failed: true,
      data: { error: expect.stringContaining("no enquiry") },
    });
    await client.close();
  });
});
