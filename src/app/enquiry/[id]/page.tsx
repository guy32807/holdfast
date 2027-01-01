import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { bookingsForEnquiry } from "../../../modules/bookings/bookings.ts";
import { money } from "../../../modules/bookings/pricing.ts";
import { toRequest } from "../../../modules/briefs/brief.ts";
import { getEnquiry } from "../../../modules/briefs/enquiries.ts";
import { can } from "../../../modules/identity/policy.ts";
import { searchRooms } from "../../../modules/venues/search.ts";
import { inWorkspace } from "../../../platform/db.ts";
import { Facts, Letter, Rooms } from "../../../ui/enquiry.tsx";
import { SignIn } from "../../../ui/sign-in.tsx";
import { day, moment } from "../../../ui/words.ts";
import { anySession } from "../../session.ts";

export const metadata: Metadata = { title: "Your enquiry", robots: { index: false } };

export default async function ClientEnquiry({ params }: { params: Promise<{ id: string }> }) {
  const { workspace, person } = await anySession();
  const { id } = await params;
  const view = await inWorkspace(workspace, async (tx) => {
    const enquiry = await getEnquiry(tx, id);
    if (!enquiry) return null;
    const request = toRequest(enquiry.brief);
    return { enquiry, bookings: await bookingsForEnquiry(tx, id), found: request && (await searchRooms(tx, request, enquiry.brandId)) };
  });
  if (!view) notFound();
  const { enquiry, bookings, found } = view;
  const live = bookings.filter((b) => b.status === "held" || b.status === "confirmed");
  return (
    <>
      <header className="top">
        <Link href="/" className="name">
          Holdfast
        </Link>
      </header>
      <main id="main" className="split">
        <section>
          <h1>Thank you, {enquiry.contact}</h1>
          <h2>What you wrote</h2>
          <Letter enquiry={enquiry} />
          <h2>What we understood</h2>
          <Facts enquiry={enquiry} />
        </section>
        <section>
          {live.map((b) => (
            <div key={b.id} className="ticket" data-brand={b.hostBrand}>
              <p className="house">{b.hostBrandName}</p>
              <h2>
                {b.room}, {b.venue}
              </h2>
              <p>
                {day(b.eventDate)} · {b.guests} guests · {money(b.totalCents, b.currency)}
              </p>
              <p>
                <strong>{b.reference}</strong> ·{" "}
                {b.status === "held" ? `held for you until ${moment(b.holdExpiresAt as Date)} UTC` : "confirmed"}
              </p>
            </div>
          ))}
          {found ? (
            <>
              <h2>{live.length ? "Other rooms" : "Rooms for you"}</h2>
              <Rooms found={found} enquiry={enquiry} bookings={bookings} canHold={can(person, "hold.place") && live.length === 0} />
            </>
          ) : (
            <p className="news">
              <strong>We need a little more to find a room.</strong> The open questions are on this page. On the team's side, someone would
              now ask you, and fill in the answer.
            </p>
          )}
          <div className="desk-door small">
            <div>
              <h2>See the other side</h2>
              <p>This is how the enquiry reaches the team.</p>
            </div>
            <SignIn label="Open it as" enquiry={enquiry.id} />
          </div>
        </section>
      </main>
    </>
  );
}
