import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { asSystem, inWorkspace, one } from "../../platform/db.ts";
import { secretFor } from "../../platform/env.ts";
import { record } from "./events.ts";

const Payment = z.object({
  messageId: z.string().min(8).max(80),
  type: z.literal("invoice.paid"),
  bookingId: z.uuid(),
  amountCents: z.number().int().positive(),
});
export type Payment = z.infer<typeof Payment>;

const FIVE_MINUTES = 300;
const MAX_BYTES = 10_000;

const mac = (time: string, body: string) => createHmac("sha256", secretFor("webhook")).update(`${time}.${body}`).digest();

export function signWebhook(body: string, now = Date.now()): string {
  const time = String(Math.floor(now / 1000));
  return `t=${time},v1=${mac(time, body).toString("hex")}`;
}

/** The time is part of what is signed, so a recorded request can't be sent again tomorrow. */
export function isSigned(body: string, header: string | null, now = Date.now()): boolean {
  const [, time, given] = header?.match(/^t=(\d{1,12}),v1=([0-9a-f]{64})$/) ?? [];
  if (!time || !given || Math.abs(now / 1000 - Number(time)) > FIVE_MINUTES) return false;
  return timingSafeEqual(mac(time, body), Buffer.from(given, "hex"));
}

/** NetSuite tells us that an invoice was paid. */
export async function receivePayment(request: Request): Promise<Response> {
  const body = await request.text();
  if (body.length > MAX_BYTES) return new Response(null, { status: 413 });
  if (!isSigned(body, request.headers.get("x-holdfast-signature"))) return new Response(null, { status: 401 });
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = Payment.safeParse(json);
  if (!parsed.success) return new Response(null, { status: 400 });
  const { messageId, bookingId, amountCents } = parsed.data;

  const home = await asSystem((tx) =>
    one(tx.query<{ workspace: string }>("select workspace_id as workspace from bookings where id = $1", [bookingId])),
  );
  if (!home) return new Response(null, { status: 404 });
  return inWorkspace(home.workspace, async (tx) => {
    const fresh = await tx.query(
      "insert into inbox (source, message_id, workspace_id) values ('netsuite', $1, $2) on conflict do nothing returning 1",
      [messageId, home.workspace],
    );
    // Senders repeat a message when our answer gets lost. The second time, "yes, got it" is the whole answer.
    if (fresh.length === 0) return Response.json({ received: true, repeated: true });
    await tx.query("update bookings set paid_cents = paid_cents + $2, updated_at = now() where id = $1", [bookingId, amountCents]);
    await record(tx, home.workspace, "booking.paid", bookingId, "NetSuite", { amountCents });
    return Response.json({ received: true });
  });
}
