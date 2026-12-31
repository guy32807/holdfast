import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { type Booking, getBooking, history } from "../../../../modules/bookings/bookings.ts";
import { money } from "../../../../modules/bookings/pricing.ts";
import { HOURS } from "../../../../modules/bookings/schedule.ts";
import { type Action, can } from "../../../../modules/identity/policy.ts";
import { inWorkspace } from "../../../../platform/db.ts";
import { ActionForm } from "../../../../ui/form.tsx";
import { day, EVENT, LAYOUT, moment, SYSTEM } from "../../../../ui/words.ts";
import { moveBooking, pay } from "../../../actions.ts";
import { teamSession } from "../../../session.ts";

const STEPS: { when: Booking["status"]; step: string; action: Action; label: string; main?: boolean }[] = [
  { when: "held", step: "confirm", action: "booking.confirm", label: "Confirm booking", main: true },
  { when: "held", step: "release", action: "hold.release", label: "Release hold" },
  { when: "confirmed", step: "cancel", action: "booking.cancel", label: "Cancel booking" },
];
const SENT: Record<string, string> = { delivered: "sent", waiting: "waiting", sending: "on its way", stuck: "stuck" };

export default async function BookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { workspace, person } = await teamSession();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { booking: b, entries } = await inWorkspace(workspace, async (tx) => ({
    booking: await getBooking(tx, id),
    entries: await history(tx, id),
  }));
  if (!b) notFound();
  const steps = STEPS.filter((s) => s.when === b.status && can(person, s.action, b));
  const mayPay = b.status === "confirmed" && b.paidCents < b.totalCents && can(person, "payment.record");
  return (
    <div className="split">
      <section>
        <p className="house" data-brand={b.hostBrand}>
          {b.hostBrandName}
        </p>
        <h1>
          {b.room}, {b.venue}
        </h1>
        <dl className="facts">
          <div>
            <dt>Reference</dt>
            <dd>{b.reference}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>
              {b.status}
              {b.holdExpiresAt && ` until ${moment(b.holdExpiresAt)} UTC`}
            </dd>
          </div>
          <div>
            <dt>Client</dt>
            <dd>{b.enquiryId ? <Link href={`/desk/enquiries/${b.enquiryId}`}>{b.account}</Link> : b.account}</dd>
          </div>
          <div>
            <dt>Wrote to</dt>
            <dd>{b.askedBrandName}</dd>
          </div>
          <div>
            <dt>When</dt>
            <dd>
              {day(b.eventDate)}
              {b.days > 1 && `, ${b.days} days`}, {HOURS[b.dayPart].from} to {HOURS[b.dayPart].to} in {b.city}
            </dd>
          </div>
          <div>
            <dt>Guests</dt>
            <dd>
              {b.guests}, {LAYOUT[b.layout as keyof typeof LAYOUT].toLowerCase()}
            </dd>
          </div>
          <div>
            <dt>Price</dt>
            <dd>
              {money(b.totalCents, b.currency)}
              {b.paidCents > 0 && `, ${money(b.paidCents, b.currency)} paid`}
            </dd>
          </div>
        </dl>
        <div className="buttons">
          {steps.map((s) => (
            <ActionForm key={s.step} action={moveBooking}>
              <input type="hidden" name="id" value={b.id} />
              <button name="step" value={s.step} className={s.main ? "main" : undefined}>
                {s.label}
              </button>
            </ActionForm>
          ))}
          {mayPay && (
            <ActionForm action={pay}>
              <input type="hidden" name="id" value={b.id} />
              <button className="main">Let NetSuite report the payment</button>
            </ActionForm>
          )}
        </div>
        {b.status === "held" && !can(person, "booking.confirm", b) && (
          <p className="fine">
            Only {b.hostBrandName} or Operations can confirm, because they will run the event. Switch person at the top to try it.
          </p>
        )}
      </section>
      <section>
        <h2>What happened</h2>
        <ol className="history">
          {entries.map((e) => (
            <li key={e.id}>
              <p>
                <strong>{EVENT[e.type] ?? e.type}</strong> by {e.actor}, {moment(e.at)} UTC{e.data.reason && `. ${e.data.reason}`}
              </p>
              {e.deliveries.map((d) => (
                <p key={d.id} className="fine">
                  {SYSTEM[d.destination]}: <span data-sync={d.status}>{SENT[d.status]}</span>
                  {d.error && ` (${d.error}, ${d.attempts} ${d.attempts === 1 ? "attempt" : "attempts"})`}
                </p>
              ))}
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
