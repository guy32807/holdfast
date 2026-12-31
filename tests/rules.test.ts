import { describe, expect, it, vi } from "vitest";
import { next, type Status, type Step } from "../src/modules/bookings/lifecycle.ts";
import { money, price } from "../src/modules/bookings/pricing.ts";
import { questions, type RawBrief, type Reader, toRequest, verify } from "../src/modules/briefs/brief.ts";
import { claudeReader } from "../src/modules/briefs/model-reader.ts";
import { readBrief } from "../src/modules/briefs/read.ts";
import { rulesReader } from "../src/modules/briefs/rules-reader.ts";
import { type Action, AGENT, CLIENT, can, TEAM } from "../src/modules/identity/policy.ts";
import { openAgentToken, openSession, signAgentToken, signSession } from "../src/modules/identity/tokens.ts";
import { retryInSeconds } from "../src/modules/integrations/outbox.ts";
import { type Candidate, rank } from "../src/modules/venues/match.ts";

const TODAY = "2027-01-04";
const read = async (text: string) => verify(await rulesReader.read(text, TODAY), text, TODAY).brief;

describe("price", () => {
  const base = { dayRateCents: 100_001, cateringCents: 7000, dayPart: "full_day", days: 1, guests: 10, catering: true } as const;
  it("adds the room and the catering", () =>
    expect(price(base)).toEqual({ roomCents: 100_001, cateringCents: 70_000, totalCents: 170_001 }));
  it("rounds a part of a day to whole cents", () => expect(price({ ...base, dayPart: "morning" }).roomCents).toBe(60_001));
  it("counts every day of both", () => expect(price({ ...base, days: 3 })).toMatchObject({ roomCents: 300_003, cateringCents: 210_000 }));
  it("leaves out catering that nobody asked for", () => expect(price({ ...base, catering: false }).cateringCents).toBe(0));
  it("shows cents only when there are some", () => {
    expect(money(170_000, "USD")).toBe("$1,700");
    expect(money(170_001, "GBP")).toBe("£1,700.01");
  });
});

describe("a booking's life", () => {
  const allowed = new Set(["held>confirm", "held>release", "held>expire", "confirmed>cancel"]);
  for (const status of ["held", "confirmed", "released", "cancelled"] as Status[]) {
    for (const step of ["confirm", "release", "expire", "cancel"] as Step[]) {
      const ok = allowed.has(`${status}>${step}`);
      it(`${status}: ${step} is ${ok ? "allowed" : "refused"}`, () => {
        if (ok) expect(next(status, step)).toBeTruthy();
        else expect(() => next(status, step)).toThrow(/This booking is/);
      });
    }
  }
});

describe("the rules reader", () => {
  it("reads a usual enquiry", async () => {
    const brief = await read(
      "We need a room in Manhattan on March 14th for 1,200 guests, two-day, budget £8k, in rows, with lunch and a live stream.",
    );
    expect(Object.fromEntries(Object.entries(brief).map(([k, f]) => [k, f?.value]))).toEqual({
      date: "2027-03-14",
      days: 2,
      guests: 1200,
      city: "New York",
      budget: 8000,
      layout: "theatre",
      needs: ["catering", "streaming"],
    });
  });
  it("takes a day without a year as the next one", async () => {
    expect((await read("Room for 5 people on 3 January")).date?.value).toBe("2028-01-03");
  });
  it("drops a date that doesn't exist", async () => expect((await read("30 people, 31 February 2027")).date).toBeUndefined());
  it("drops a date in the past", async () => expect((await read("30 people on 2026-12-01")).date).toBeUndefined());
});

describe("a fact needs proof", () => {
  const text = "We are 40 people and want a room in London.";
  const check = (raw: RawBrief) => verify(raw, text, TODAY);
  it("keeps a fact with the client's own words", () =>
    expect(check({ guests: { value: 40, quote: "40 PEOPLE" } }).brief.guests?.value).toBe(40));
  it.each([
    ["a quote that isn't in the text", { guests: { value: 40, quote: "forty of us" } }],
    ["no quote", { guests: { value: 40, quote: "" } }],
    ["a number that the quote doesn't show", { guests: { value: 400, quote: "40 people" } }],
    ["a value that isn't allowed", { city: { value: "Paris", quote: "London" } }],
    ["a text where a number belongs", { guests: { value: "40", quote: "40 people" } }],
    ["a need without its own quote", { needs: [{ value: "streaming", quote: "" }] }],
  ] as [string, RawBrief][])("drops %s", (_, raw) => {
    const { brief, dropped } = check(raw);
    expect(brief).toEqual({});
    expect(dropped).toHaveLength(1);
  });
  it("keeps the need that is proven, and drops the ones beside it", () => {
    const needs = [
      { value: "daylight", quote: "a room" },
      { value: "catering", quote: "" },
      { value: "streaming", quote: "live stream" },
    ];
    const { brief, dropped } = check({ needs });
    expect(brief.needs?.value).toEqual(["daylight"]);
    expect(dropped).toEqual(["needs"]);
  });
  it("asks for what is missing, and only that", () => {
    const { brief } = check({ guests: { value: 40, quote: "40 people" }, city: { value: "London", quote: "London" } });
    expect(questions(brief).map((q) => q.field)).toEqual(["date"]);
    expect(toRequest(brief)).toBeNull();
  });
});

describe("the model reader", () => {
  const none = { date: null, days: null, dayPart: null, guests: null, layout: null, city: null, budget: null, needs: [] };
  const client = (reply: object) => ({ messages: { parse: vi.fn(async () => reply) } }) as never;
  const text = "Lunch for 25 people in London";

  it("turns the answer into a checked brief", async () => {
    const answer = {
      ...none,
      guests: { value: 25, quote: "25 people" },
      city: { value: "Chicago", quote: "Chicago" },
      needs: [{ need: "catering", quote: "Lunch" }],
    };
    const { brief, reader } = await readBrief(text, TODAY, claudeReader(client({ stop_reason: "end_turn", parsed_output: answer })));
    expect(reader).toBe("claude-opus-5-6");
    expect(brief.guests?.value).toBe(25);
    expect(brief.needs?.value).toEqual(["catering"]);
    expect(brief.city).toBeUndefined(); // it made Chicago up
  });
  it.each([
    ["refuses", claudeReader(client({ stop_reason: "refusal", parsed_output: null }))],
    ["is cut off", claudeReader(client({ stop_reason: "max_tokens", parsed_output: null }))],
    ["can't be reached", { name: "gone", read: () => Promise.reject(new Error("no network")) } as Reader],
  ])("lets the rules take over when the model %s", async (_, reader) => {
    const result = await readBrief(text, TODAY, reader);
    expect(result.reader).toBe("rules");
    expect(result.brief.city?.value).toBe("London");
  });
});

describe("ranking rooms", () => {
  const room = (id: string, over: Partial<Candidate> = {}): Candidate => ({
    id,
    name: id,
    venue: "V",
    city: "London",
    currency: "GBP",
    brandId: "linden",
    brand: "Linden",
    theatre: 100,
    cabaret: 60,
    standing: 150,
    dayRateCents: 100_000,
    cateringCents: 1000,
    features: ["step_free"],
    taken: false,
    otherDates: [],
    ...over,
  });
  const request = {
    date: "2027-03-01",
    days: 1,
    dayPart: "full_day",
    guests: 80,
    layout: "theatre",
    city: "London",
    budgetCents: null,
    needs: [],
  } as const;
  const ask = (rooms: Candidate[], over = {}) => rank(rooms, { ...request, needs: [], ...over }, "assembly");

  it("never offers a room that is too small, and says how many there were", () => {
    const result = ask([room("a"), room("b", { theatre: 79 })]);
    expect(result.free.map((m) => m.room.id)).toEqual(["a"]);
    expect(result.tooSmall).toBe(1);
  });
  it("counts the places of the asked layout", () => expect(ask([room("a")], { layout: "cabaret" }).free).toEqual([]));
  it("prefers the room that fits better", () => expect(ask([room("huge", { theatre: 400 }), room("fits")]).free[0]?.room.id).toBe("fits"));
  it("puts a room without step-free access last when someone needs it", () => {
    const { free } = ask([room("steps", { features: [], brandId: "assembly", theatre: 80 }), room("free", { theatre: 400 })], {
      needs: ["step_free"],
    });
    expect(free.map((m) => m.room.id)).toEqual(["free", "steps"]);
    expect(free[1]?.gaps).toContain("No step-free access");
  });
  it("says how far over budget a room is", () =>
    expect(ask([room("a")], { budgetCents: 80_000 }).free[0]?.gaps).toContain("25% over budget"));
  it("marks a sister brand", () =>
    expect(ask([room("a"), room("b", { brandId: "assembly" })]).free.map((m) => m.sisterBrand)).toEqual([false, true]));
});

describe("permissions", () => {
  const [maya, jonas, , priya, sam] = TEAM as unknown as [never, never, never, never, never];
  const subject = { hostBrand: "linden", askedBrand: "assembly" };
  const table: [Action, Record<string, boolean>][] = [
    ["desk.view", { client: false, agent: false, maya: true, jonas: true, priya: true, sam: true }],
    ["hold.place", { client: true, agent: false, maya: true, jonas: true, priya: false, sam: true }],
    ["booking.confirm", { client: false, agent: false, maya: false, jonas: true, priya: false, sam: true }],
    ["booking.cancel", { client: false, agent: false, maya: false, jonas: true, priya: false, sam: true }],
    ["hold.release", { client: false, agent: false, maya: true, jonas: true, priya: false, sam: true }],
    ["proposal.make", { client: false, agent: true, maya: true, jonas: true, priya: false, sam: true }],
    ["proposal.decide", { client: false, agent: false, maya: true, jonas: true, priya: false, sam: true }],
    ["payment.record", { client: false, agent: false, maya: false, jonas: false, priya: true, sam: true }],
    ["sync.manage", { client: false, agent: false, maya: false, jonas: false, priya: true, sam: true }],
    ["brief.correct", { client: false, agent: false, maya: true, jonas: true, priya: false, sam: true }],
    ["agent.connect", { client: false, agent: false, maya: true, jonas: true, priya: false, sam: true }],
  ];
  const people = { client: CLIENT, agent: AGENT, maya, jonas, priya, sam };
  it.each(table)("%s", (action, expected) => {
    expect(Object.fromEntries(Object.entries(people).map(([name, p]) => [name, can(p, action, subject)]))).toEqual(expected);
  });
});

describe("tokens", () => {
  const ws = "11111111-2222-4333-8444-555555555555";
  it("opens what it signed", async () => {
    expect(await openSession(await signSession(ws, "priya"))).toMatchObject({ workspace: ws, person: { role: "finance" } });
    expect(await openAgentToken(`Bearer ${await signAgentToken(ws)}`)).toBe(ws);
  });
  it("refuses an agent's pass as a session, and the other way round", async () => {
    expect(await openSession(await signAgentToken(ws))).toBeNull();
    expect(await openAgentToken(`Bearer ${await signSession(ws, "sam")}`)).toBeNull();
  });
  it("refuses a changed token, an unknown person and nothing at all", async () => {
    const [head, , tail] = (await signSession(ws, "maya")).split(".");
    const body = Buffer.from(JSON.stringify({ ws, sub: "sam", aud: "session", exp: 9_999_999_999 })).toString("base64url");
    expect(await openSession(`${head}.${body}.${tail}`)).toBeNull();
    expect(await openSession(await signSession(ws, "mallory"))).toBeNull();
    expect(await openSession(undefined)).toBeNull();
    expect(await openAgentToken(null)).toBeNull();
  });
});

it("waits longer after each failure", () => {
  expect([1, 2, 3, 4, 5].map((n) => retryInSeconds(n, 0.5))).toEqual([5, 20, 80, 320, 1280]);
});
