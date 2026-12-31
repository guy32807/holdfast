import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { type Booking, changeBooking, placeHold } from "../src/modules/bookings/bookings.ts";
import { type Person, TEAM } from "../src/modules/identity/policy.ts";
import { runPipeline } from "../src/modules/insights/pipeline.ts";
import { crossBrand, occupancy } from "../src/modules/insights/reports.ts";
import { deliverDue, MAX_ATTEMPTS, retryNow } from "../src/modules/integrations/outbox.ts";
import { meddle, reconcile, repair } from "../src/modules/integrations/reconcile.ts";
import { connect } from "../src/modules/integrations/simulator.ts";
import { receivePayment, signWebhook } from "../src/modules/integrations/webhook.ts";
import { asSystem, inWorkspace, one, type Tx } from "../src/platform/db.ts";
import { freshDatabase } from "./setup.ts";

const db = freshDatabase();
const sam = TEAM[4] as Person;
const inWs = <T>(work: (tx: Tx) => Promise<T>) => inWorkspace(db.workspace(), work);

let turn = 0;
async function book(confirm = true, asked = "assembly"): Promise<Booking> {
  const date = new Date(Date.now() + (200 + turn++) * 86_400_000).toISOString().slice(0, 10);
  return inWs(async (tx) => {
    const e = await one(
      tx.query<{ id: string; account: string }>("select id, account_id as account from enquiries order by created_at limit 1"),
    );
    if (!e) throw new Error("no enquiry");
    const b = await placeHold(tx, db.workspace(), sam, {
      enquiryId: e.id,
      accountId: e.account,
      askedBrand: asked,
      roomId: "pearl-seminar",
      request: {
        date,
        days: 1,
        dayPart: "full_day",
        guests: 30,
        layout: "theatre",
        city: "New York",
        budgetCents: null,
        needs: ["catering"],
      },
    });
    if (confirm) await changeBooking(tx, db.workspace(), sam, b.id, "confirm");
    return b;
  });
}
const step = (id: string, what: "confirm" | "release" | "cancel") => inWs((tx) => changeBooking(tx, db.workspace(), sam, id, what));
const theirs = (system: string, id: string) =>
  inWs((tx) =>
    one(
      tx.query<{ body: Record<string, never>; writes: number }>(
        "select body, writes from sim.records where system = $1 and external_id = $2",
        [system, id],
      ),
    ),
  );
const messages = (id: string) =>
  inWs((tx) =>
    tx.query<{ destination: string; status: string; attempts: number; error: string | null }>(
      "select destination, status, attempts, last_error as error from deliveries where subject_id = $1 order by id",
      [id],
    ),
  );
const outage = (system: string, on: boolean) =>
  inWs((tx) =>
    tx.query(on ? "insert into sim.outages values ($2, $1)" : "delete from sim.outages where system = $1 and workspace_id = $2", [
      system,
      db.workspace(),
    ]),
  );
const makeDue = () => asSystem((tx) => tx.query("update deliveries set next_attempt_at = now() where status <> 'delivered'"));
const send = (connection = connect) => deliverDue({ workspace: db.workspace(), connection });

beforeEach(async () => {
  await send(); // nothing left over from the test before
});

describe("sending", () => {
  it("tells Salesforce about a hold, and NetSuite only once it is confirmed", async () => {
    const b = await book(false);
    await send();
    expect((await theirs("salesforce", b.id))?.body).toMatchObject({
      StageName: "Proposal/Price Quote",
      Amount: b.totalCents / 100,
      Asked_Brand__c: "Assembly Row",
      Host_Brand__c: "The Linden Rooms",
    });
    expect(await theirs("netsuite", b.id)).toBeUndefined();
    await step(b.id, "confirm");
    await send();
    expect((await theirs("salesforce", b.id))?.body).toMatchObject({ StageName: "Closed Won" });
    expect((await theirs("netsuite", b.id))?.body).toMatchObject({
      otherRefNum: b.reference,
      total: b.totalCents / 100,
      orderStatus: { id: "B" },
      item: { items: [{ rate: b.roomCents / 100 }, { rate: b.cateringCents / 100 }] },
    });
  });
  it("cancels the order there too", async () => {
    const b = await book();
    await send(); // they know about the order before it is cancelled
    await step(b.id, "cancel");
    await send();
    expect((await theirs("netsuite", b.id))?.body).toMatchObject({ orderStatus: { id: "C" } });
    expect((await theirs("salesforce", b.id))?.body).toMatchObject({ StageName: "Closed Lost" });
  });
  it("sends only the newest of several changes, once", async () => {
    const b = await book();
    expect(await messages(b.id)).toHaveLength(3);
    expect(await send()).toEqual({ sent: 2, failed: 0 });
    expect((await theirs("salesforce", b.id))?.writes).toBe(1);
    expect((await messages(b.id)).every((m) => m.status === "delivered")).toBe(true);
  });
  it("keeps the booking and tries again while NetSuite is down", async () => {
    await outage("netsuite", true);
    const b = await book();
    expect(await send()).toEqual({ sent: 1, failed: 1 });
    expect(await send()).toEqual({ sent: 0, failed: 0 }); // not due yet
    expect((await messages(b.id)).find((m) => m.destination === "netsuite")).toMatchObject({
      status: "waiting",
      attempts: 1,
      error: "NetSuite answered 503",
    });
    await outage("netsuite", false);
    await makeDue();
    expect(await send()).toEqual({ sent: 1, failed: 0 });
    expect(await theirs("netsuite", b.id)).toBeDefined();
  });
  it("gives up after a while, says so, and starts again when asked", async () => {
    await outage("netsuite", true);
    const b = await book();
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      await makeDue();
      await send();
    }
    const state = async () => (await messages(b.id)).find((m) => m.destination === "netsuite")?.status;
    expect(await state()).toBe("stuck");
    await outage("netsuite", false);
    expect(await inWs(retryNow)).toBeGreaterThanOrEqual(1);
    await send();
    expect(await state()).toBe("delivered");
  });
  it("doesn't repeat a message that the other side calls wrong", async () => {
    const b = await book(false);
    await send((ws, system) => ({ ...connect(ws, system), fetch: async () => new Response(null, { status: 400 }) }));
    expect(await messages(b.id)).toMatchObject([{ status: "stuck", attempts: 1, error: "Salesforce answered 400" }]);
    await inWs(retryNow);
  });
  it("sends again after a sender has died half-way, without a second record", async () => {
    const b = await book(false);
    await send();
    // The record is there, but the "delivered" mark was lost with the process.
    await asSystem((tx) =>
      tx.query("update deliveries set status = 'sending', next_attempt_at = now() - interval '1 second' where subject_id = $1", [b.id]),
    );
    expect(await send()).toEqual({ sent: 1, failed: 0 });
    expect((await theirs("salesforce", b.id))?.writes).toBe(2);
  });
  it("never sends two messages about one booking at the same time", async () => {
    const b = await book(false);
    let open = 0;
    let most = 0;
    const slow: typeof connect = (ws, system) => {
      const real = connect(ws, system);
      return {
        ...real,
        fetch: async (...args) => {
          most = Math.max(most, ++open);
          await new Promise((r) => setTimeout(r, 30));
          open--;
          return real.fetch(...args);
        },
      };
    };
    const first = send(slow);
    await new Promise((r) => setTimeout(r, 15));
    await step(b.id, "release");
    await Promise.all([first, send(slow), send(slow)]);
    expect(most).toBe(1);
    await send();
    expect((await theirs("salesforce", b.id))?.body).toMatchObject({ StageName: "Closed Lost" });
  });
  it("needs a pass", async () => {
    const at = { ...connect(db.workspace(), "salesforce"), token: async () => "wrong" };
    const b = await book(false);
    await send(() => at);
    expect(await messages(b.id)).toMatchObject([{ status: "waiting", error: "Salesforce answered 401" }]);
  });
});

describe("a payment comes in", () => {
  const post = (body: string, signature = signWebhook(body)) =>
    receivePayment(
      new Request("https://app.test/api/webhooks/netsuite", { method: "POST", body, headers: { "x-holdfast-signature": signature } }),
    );
  const message = (bookingId: string, over = {}) =>
    JSON.stringify({ messageId: randomUUID(), type: "invoice.paid", bookingId, amountCents: 5000, ...over });
  const paid = async (id: string) =>
    (await inWs((tx) => one(tx.query<{ p: number }>("select paid_cents as p from bookings where id = $1", [id]))))?.p;

  it("counts once, however often it is sent", async () => {
    const b = await book();
    const body = message(b.id);
    expect((await post(body)).status).toBe(200);
    expect(await (await post(body)).json()).toEqual({ received: true, repeated: true });
    expect(await paid(b.id)).toBe(5000);
  });
  it("refuses a message that isn't signed, was changed, or is old", async () => {
    const b = await book();
    const body = message(b.id);
    expect((await post(body, "")).status).toBe(401);
    expect((await post(body.replace("5000", "9000"), signWebhook(body))).status).toBe(401);
    expect((await post(body, signWebhook(body, Date.now() - 600_000))).status).toBe(401);
    expect(await paid(b.id)).toBe(0);
  });
  it("refuses nonsense that is signed", async () => {
    expect((await post("{")).status).toBe(400);
    expect((await post(message(randomUUID(), { amountCents: -1 }))).status).toBe(400);
    expect((await post(message(randomUUID()))).status).toBe(404);
    expect((await post("x".repeat(20_000))).status).toBe(413);
  });
});

describe("comparing the books", () => {
  it("finds an order that someone changed by hand, and repairs it", async () => {
    await book();
    await send();
    const before = await reconcile(db.workspace());
    expect(before.checked).toBeGreaterThan(0);
    expect(before.differences).toEqual([]);
    expect(await meddle(db.workspace())).toBe(true);
    const { differences } = await reconcile(db.workspace());
    expect(differences).toMatchObject([{ what: "The amount differs" }]);
    const [wrong] = differences;
    if (!wrong) throw new Error("no difference");
    expect(wrong.oursCents - (wrong.theirsCents ?? 0)).toBe(50_000);
    await repair(db.workspace(), wrong.bookingId, "Sam");
    await send();
    expect((await reconcile(db.workspace())).differences).toEqual([]);
  });
  it("finds an order that is missing there", async () => {
    const b = await book();
    await send();
    await asSystem((tx) => tx.query("delete from sim.records where external_id = $1", [b.id]));
    expect((await reconcile(db.workspace())).differences).toMatchObject([
      { bookingId: b.id, what: "NetSuite has no order", theirsCents: null },
    ]);
    await repair(db.workspace(), b.id, "Sam");
    await send();
  });
});

describe("the warehouse", () => {
  it("loads everything once, and after that only what changed", async () => {
    const first = await runPipeline(db.workspace());
    expect(first.ok).toBe(true);
    expect(first.rowsChanged).toBeGreaterThan(50);
    expect(first.scoresSent).toBeGreaterThan(5);
    expect(await runPipeline(db.workspace())).toMatchObject({ rowsChanged: 0, scoresSent: 0, ok: true });
    await book();
    expect(await runPipeline(db.workspace())).toMatchObject({ rowsChanged: 1, ok: true });
  });
  it("brings the stage of an account back to Salesforce", async () => {
    await send();
    const [row] = await inWs((tx) => tx.query<{ id: string; stage: string }>("select account_id as id, stage from mart.accounts limit 1"));
    if (!row) throw new Error("no account");
    expect((await theirs("salesforce", row.id))?.body).toMatchObject({ Relationship_Stage__c: row.stage });
  });
  it("reports what sister brands won", async () => {
    await book(true, "assembly");
    await runPipeline(db.workspace());
    const won = await inWs((tx) => crossBrand(tx));
    expect(won).toContainEqual(expect.objectContaining({ asked: "Assembly Row", hosted: "The Linden Rooms", currency: "USD" }));
    const use = await inWs((tx) => occupancy(tx, 8));
    expect(use).toHaveLength(6);
    for (const v of use) expect(v.soldDays + v.heldDays).toBeLessThanOrEqual(v.roomDays);
  });
  it("sends no scores when a check fails", async () => {
    await asSystem((tx) =>
      tx.query(
        "update mart.bookings set total_cents = total_cents + 1 where status = 'confirmed' and booking_id = (select id from bookings where status = 'confirmed' and updated_at < now() - interval '1 hour' limit 1)",
      ),
    );
    await asSystem((tx) => tx.query("update mart.accounts set sent_stage = null"));
    const run = await runPipeline(db.workspace());
    expect(run).toMatchObject({ ok: false, scoresSent: 0 });
    expect(run.checks["the money adds up"]).toBe(1);
  });
});
