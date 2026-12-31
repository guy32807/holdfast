import type { Booking } from "../bookings/bookings.ts";

/** Where to send, with what pass. In the demo `fetch` is the simulator; the requests are the same. */
export interface Connection {
  baseUrl: string;
  token: () => Promise<string>;
  fetch: typeof fetch;
}

/** `retry` separates "try again later" from "this message is wrong and always will be". */
export class SendError extends Error {
  readonly retry: boolean;
  constructor(message: string, retry: boolean) {
    super(message);
    this.name = "SendError";
    this.retry = retry;
  }
}

const TIMEOUT_MS = 10_000;

async function send(at: Connection, system: string, method: string, path: string, body?: object): Promise<unknown> {
  let response: Response;
  try {
    response = await at.fetch(`${at.baseUrl}${path}`, {
      method,
      headers: { authorization: `Bearer ${await at.token()}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : null,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new SendError(`${system} can't be reached`, true);
  }
  if (response.ok) return response.status === 204 ? null : response.json();
  const { status } = response;
  // An expired pass (401), "too fast" (429) and trouble on their side (5xx) pass by themselves. Other answers don't.
  throw new SendError(`${system} answered ${status}`, status === 401 || status === 408 || status === 429 || status >= 500);
}

const units = (cents: number) => cents / 100;

/** Salesforce REST API: PATCH on an external ID creates the record or updates it, so sending twice is harmless. */
export function salesforce(at: Connection) {
  const upsert = (object: string, id: string, fields: object) =>
    send(at, "Salesforce", "PATCH", `/services/data/v66.0/sobjects/${object}/Holdfast_Id__c/${id}`, fields);
  const STAGE = { held: "Proposal/Price Quote", confirmed: "Closed Won", released: "Closed Lost", cancelled: "Closed Lost" } as const;
  return {
    async booking(b: Booking) {
      await upsert("Account", b.accountId, { Name: b.account });
      await upsert("Opportunity", b.id, {
        Name: `${b.reference} ${b.room}, ${b.venue}`,
        StageName: STAGE[b.status],
        CloseDate: b.eventDate,
        Amount: units(b.totalCents),
        CurrencyIsoCode: b.currency,
        Account: { Holdfast_Id__c: b.accountId },
        Host_Brand__c: b.hostBrandName,
        Asked_Brand__c: b.askedBrandName,
        Paid__c: b.paidCents >= b.totalCents,
      });
    },
    /** Reverse ETL: what the warehouse knows, on the screen where the sales team works. */
    async account(a: { id: string; name: string; stage: string; events: number; lastEvent: string | null }) {
      await upsert("Account", a.id, { Name: a.name, Relationship_Stage__c: a.stage, Events_Held__c: a.events, Last_Event__c: a.lastEvent });
    },
  };
}

/** NetSuite REST record service: PUT on `eid:` creates the record or updates it. */
export function netsuite(at: Connection) {
  const record = (type: string, id: string) => `/services/rest/record/v1/${type}/eid:${id}`;
  return {
    async booking(b: Booking) {
      await send(at, "NetSuite", "PUT", record("customer", b.accountId), { companyName: b.account, isPerson: false });
      // replace=item swaps the order lines. Without it, a second send would add them again.
      await send(at, "NetSuite", "PUT", `${record("salesOrder", b.id)}?replace=item`, {
        entity: { externalId: b.accountId },
        otherRefNum: b.reference,
        tranDate: b.eventDate,
        currency: { externalId: b.currency },
        orderStatus: { id: b.status === "cancelled" ? "C" : "B" },
        item: {
          items: [
            { item: { externalId: "ROOM-HIRE" }, quantity: 1, rate: units(b.roomCents) },
            ...(b.cateringCents ? [{ item: { externalId: "CATERING" }, quantity: 1, rate: units(b.cateringCents) }] : []),
          ],
        },
        total: units(b.totalCents),
      });
    },
    /** What NetSuite believes. Null if it has never heard of the booking. */
    async order(bookingId: string): Promise<{ totalCents: number; cancelled: boolean } | null> {
      try {
        const order = (await send(at, "NetSuite", "GET", record("salesOrder", bookingId))) as {
          total: number;
          orderStatus: { id: string };
        };
        return { totalCents: Math.round(order.total * 100), cancelled: order.orderStatus.id === "C" };
      } catch (error) {
        if (error instanceof SendError && error.message.endsWith("404")) return null;
        throw error;
      }
    },
  };
}
