import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decide, openProposals, propose } from "../src/modules/agents/proposals.ts";
import { type Booking, bookingsForEnquiry, changeBooking, getBooking, history, placeHold } from "../src/modules/bookings/bookings.ts";
import { toRequest } from "../src/modules/briefs/brief.ts";
import { correctBrief, createEnquiry, getEnquiry, listEnquiries } from "../src/modules/briefs/enquiries.ts";
import { AGENT, CLIENT, type Person, TEAM } from "../src/modules/identity/policy.ts";
import { closeOldWorkspaces, examples, openWorkspace } from "../src/modules/identity/workspace.ts";
import { readerInUse } from "../src/modules/insights/reports.ts";
import { tick } from "../src/modules/jobs.ts";
import { calendar, searchRooms } from "../src/modules/venues/search.ts";
import { asSystem, inWorkspace, migrate, type Tx } from "../src/platform/db.ts";
import { freshDatabase, onServer } from "./setup.ts";

const db = freshDatabase();
const [maya, jonas, , priya] = TEAM as unknown as [Person, Person, Person, Person];
const inWs = <T>(work: (tx: Tx) => Promise<T>) => inWorkspace(db.workspace(), work);

let turn = 0;
/** An enquiry on its own future day, far from the seeded ones, so tests don't get in each other's way. */
async function enquire(body = "", brand: "assembly" | "linden" | "atelier" = "assembly"): Promise<string> {
  const date = new Date(Date.now() + (200 + 3 * turn++) * 86_400_000).toISOString().slice(0, 10);
  return createEnquiry(db.workspace(), {
    company: "Test Company",
    contact: "Robin",
    brand,
    body: `30 people in New York on ${date}. ${body}`,
  });
}
async function hold(enquiryId: string, roomId = "pearl-seminar", person: Person = CLIENT): Promise<Booking> {
  return inWs(async (tx) => {
    const e = await getEnquiry(tx, enquiryId);
    if (!e) throw new Error("no enquiry");
    const request = toRequest(e.brief);
    if (!request) throw new Error("incomplete");
    return placeHold(tx, db.workspace(), person, { enquiryId, accountId: e.accountId, askedBrand: e.brandId, roomId, request });
  });
}
const stateOf = async (id: string) => (await inWs((tx) => getBooking(tx, id)))?.status;

describe("the main story", () => {
  it("offers a sister brand's room when the asked brand is full", async () => {
    const example = examples()[0];
    if (!example) throw new Error("no example");
    const id = await createEnquiry(db.workspace(), { ...example, brand: "assembly" });
    const found = await inWs(async (tx) => {
      const e = await getEnquiry(tx, id);
      const request = e && toRequest(e.brief);
      if (!request) throw new Error("incomplete");
      expect(request).toMatchObject({
        guests: 110,
        city: "New York",
        dayPart: "full_day",
        layout: "theatre",
        budgetCents: 2_500_000,
        needs: ["catering", "streaming", "step_free"],
      });
      return searchRooms(tx, request, e.brandId);
    });
    expect(found.taken.map((m) => m.room.id).sort()).toEqual(["bryant-forum", "bryant-gallery"]);
    expect(found.taken.every((m) => m.room.otherDates.length > 0)).toBe(true);
    expect(found.free[0]).toMatchObject({ sisterBrand: true, room: { id: "pearl-lecture" } });
  });
});

describe("one room, one event", () => {
  it.skipIf(!onServer)("lets exactly one of ten people have the room", async () => {
    const date = "2031-05-06";
    const ids = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        createEnquiry(db.workspace(), {
          company: `Racer ${i}`,
          contact: "Robin",
          brand: "linden",
          body: `30 people in New York on ${date}`,
        }),
      ),
    );
    const results = await Promise.allSettled(ids.map((id) => hold(id)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "room_taken" });
  });
  it("refuses a slot that overlaps, and allows the one after the turnaround", async () => {
    const day = "2031-06-10";
    const ask = (part: string) =>
      createEnquiry(db.workspace(), {
        company: "Test Company",
        contact: "Robin",
        brand: "linden",
        body: `30 people in New York on ${day}, ${part}`,
      });
    await hold(await ask("full day"));
    await expect(hold(await ask("afternoon"))).rejects.toMatchObject({ code: "room_taken" });
    await expect(hold(await ask("evening"))).resolves.toMatchObject({ status: "held" });
  });
  it("gives the same hold when the button is pressed twice", async () => {
    const id = await enquire();
    expect((await hold(id)).id).toBe((await hold(id)).id);
    expect(await inWs((tx) => bookingsForEnquiry(tx, id))).toHaveLength(1);
  });
  it("starts at eight in the morning at the venue, before and after the clocks change", async () => {
    const start = async (date: string) => {
      const id = await createEnquiry(db.workspace(), {
        company: "Test Company",
        contact: "Robin",
        brand: "linden",
        body: `30 people in London on ${date}`,
      });
      const b = await hold(id, "aldgate-library");
      const [row] = await inWs((tx) =>
        tx.query<{ t: string }>("select to_char(lower(during) at time zone 'UTC', 'HH24:MI') as t from bookings where id = $1", [b.id]),
      );
      return row?.t;
    };
    expect(await start("2031-03-28")).toBe("08:00"); // London on winter time
    expect(await start("2031-03-31")).toBe("07:00"); // one hour ahead of UTC
  });
  it("refuses a room that is too small or in another city", async () => {
    const id = await createEnquiry(db.workspace(), {
      company: "Test Company",
      contact: "Robin",
      brand: "linden",
      body: "100 people in New York on 2031-07-01",
    });
    await expect(hold(id)).rejects.toMatchObject({ code: "too_small" });
    await expect(hold(id, "dearborn-hall")).rejects.toMatchObject({ code: "no_room" });
  });
});

describe("holds", () => {
  it("lets the host brand confirm, and nobody else", async () => {
    const b = await hold(await enquire());
    for (const person of [maya, priya, CLIENT, AGENT]) {
      await expect(inWs((tx) => changeBooking(tx, db.workspace(), person, b.id, "confirm"))).rejects.toMatchObject({ code: "not_allowed" });
    }
    await inWs((tx) => changeBooking(tx, db.workspace(), jonas, b.id, "confirm"));
    expect(await stateOf(b.id)).toBe("confirmed");
    const log = await inWs((tx) => history(tx, b.id));
    expect(log.map((e) => [e.type, e.actor, e.deliveries.map((d) => d.destination)])).toEqual([
      ["booking.held", "Client", ["salesforce"]],
      ["booking.confirmed", "Jonas", ["netsuite", "salesforce"]],
    ]);
  });
  it("frees the room when a hold runs out, and a late confirmation is refused", async () => {
    const first = await hold(await enquire());
    await asSystem((tx) => tx.query("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [first.id]));
    await expect(inWs((tx) => changeBooking(tx, db.workspace(), jonas, first.id, "confirm"))).rejects.toMatchObject({
      code: "hold_expired",
    });
    // Someone else can have it at once, before the clock has turned.
    const id = await createEnquiry(db.workspace(), {
      company: "Second Company",
      contact: "Kim",
      brand: "linden",
      body: `30 people in New York on ${first.eventDate}`,
    });
    await expect(hold(id)).resolves.toMatchObject({ status: "held" });
    expect(await stateOf(first.id)).toBe("released");
  });
  it("releases old holds by the clock", async () => {
    const b = await hold(await enquire());
    await asSystem((tx) => tx.query("update bookings set hold_expires_at = now() - interval '1 minute' where id = $1", [b.id]));
    expect((await tick()).expired).toBeGreaterThanOrEqual(1);
    expect(await stateOf(b.id)).toBe("released");
  });
  it("keeps the booking unchanged when its message can't be written", async () => {
    const b = await hold(await enquire());
    await expect(
      inWs(async (tx) => {
        await changeBooking(tx, db.workspace(), jonas, b.id, "confirm");
        throw new Error("crash before commit");
      }),
    ).rejects.toThrow("crash");
    expect(await stateOf(b.id)).toBe("held");
    expect(await inWs((tx) => history(tx, b.id))).toHaveLength(1);
  });
});

describe("an agent's suggestion", () => {
  it("is there from the start, and becomes a hold when a person accepts it", async () => {
    const [proposal] = await inWs((tx) => openProposals(tx));
    if (!proposal) throw new Error("no proposal");
    const b = await inWs((tx) => decide(tx, db.workspace(), jonas, proposal.id, true));
    expect(b).toMatchObject({ roomId: "pearl-seminar", status: "held" });
    await expect(inWs((tx) => decide(tx, db.workspace(), jonas, proposal.id, true))).rejects.toMatchObject({ code: "decided" });
  });
  it("can't be made for a room that doesn't fit, and can't be decided by an agent", async () => {
    const enquiryId = await enquire("theatre style");
    const make = (roomId: string) => inWs((tx) => propose(tx, db.workspace(), AGENT, { enquiryId, roomId, reason: "It fits well" }));
    await expect(make("bryant-nothing")).rejects.toMatchObject({ code: "no_fit" });
    const id = await make("pearl-seminar");
    await expect(inWs((tx) => decide(tx, db.workspace(), AGENT, id, true))).rejects.toMatchObject({ code: "not_allowed" });
    await inWs((tx) => decide(tx, db.workspace(), maya, id, false));
    expect(await inWs((tx) => bookingsForEnquiry(tx, enquiryId))).toEqual([]);
  });
});

describe("corrections", () => {
  it("changes the brief and counts what the reader got wrong", async () => {
    const id = await enquire();
    const change = (person: Person, changes: object) => inWs((tx) => correctBrief(tx, db.workspace(), person, id, changes));
    await expect(change(priya, { guests: 45 })).rejects.toMatchObject({ code: "not_allowed" });
    await expect(change(maya, { guests: -1 })).rejects.toMatchObject({ code: "bad_value" });
    expect(await change(maya, { guests: 45, city: "New York", needs: [] })).toBe(1);
    expect((await inWs((tx) => getEnquiry(tx, id)))?.brief.guests).toEqual({ value: 45, quote: null, from: "person" });
    expect(await change(maya, { date: "" })).toBe(1);
    expect((await inWs((tx) => getEnquiry(tx, id)))?.brief.date).toBeUndefined();
    expect(await inWs((tx) => readerInUse(tx))).toContainEqual(expect.objectContaining({ field: "guests", corrected: 1 }));
  });
});

describe("workspaces", () => {
  it("hides one visitor's data from another, even without a where clause", async () => {
    const other = await openWorkspace();
    const mine = await hold(await enquire());
    expect(await inWorkspace(other, (tx) => getBooking(tx, mine.id))).toBeUndefined();
    const owners = await inWorkspace(other, (tx) => tx.query<{ w: string }>("select distinct workspace_id as w from bookings"));
    expect(owners).toEqual([{ w: other }]);
    await expect(
      inWorkspace(other, (tx) => tx.query("insert into accounts (workspace_id, name) values ($1, 'Intruder')", [db.workspace()])),
    ).rejects.toThrow(/row-level security/);
    await inWorkspace(other, (tx) => tx.query("update bookings set status = 'cancelled' where id = $1", [mine.id]));
    expect(await stateOf(mine.id)).toBe("held");
  });
  it("shows nothing without a workspace", async () => {
    const rows = await asSystem(async (tx) => {
      await tx.query("select set_config('role', 'holdfast_app', true)");
      return tx.query("select 1 from bookings");
    });
    expect(rows).toEqual([]);
  });
  it("protects every table that has a workspace", async () => {
    const open = await asSystem((tx) =>
      tx.query(
        `select c.table_schema || '.' || c.table_name as t from information_schema.columns c
         join pg_class k on k.oid = format('%I.%I', c.table_schema, c.table_name)::regclass
       where c.column_name = 'workspace_id' and not (k.relrowsecurity and exists (select from pg_policy p where p.polrelid = k.oid))`,
      ),
    );
    expect(open).toEqual([]);
  });
  it("starts with a living calendar", async () => {
    const cells = await inWs((tx) => calendar(tx, new Date().toISOString().slice(0, 10), 14));
    expect(cells).toHaveLength(13 * 14);
    expect(cells.some((c) => c.bookings.length > 0)).toBe(true);
    expect((await inWs((tx) => listEnquiries(tx))).length).toBeGreaterThanOrEqual(5);
  });
  it("is deleted after two days, with everything in it", async () => {
    const old = await openWorkspace();
    await asSystem((tx) => tx.query("update workspaces set created_at = now() - interval '3 days' where id = $1", [old]));
    expect(await asSystem(closeOldWorkspaces)).toBe(1);
    expect(await asSystem((tx) => tx.query("select 1 from bookings where workspace_id = $1", [old]))).toEqual([]);
  });
  it("finds nothing for an id that isn't one", async () => {
    expect(await inWs((tx) => getEnquiry(tx, "'; drop table bookings; --"))).toBeUndefined();
    expect(await inWs((tx) => getEnquiry(tx, randomUUID()))).toBeUndefined();
  });
});

it("applies each migration once", async () => {
  const shared = await (globalThis as unknown as { holdfastDb: Promise<Parameters<typeof migrate>[0]> }).holdfastDb;
  expect(await migrate(shared)).toEqual([]);
});
