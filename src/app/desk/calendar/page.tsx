import Link from "next/link";
import { calendar, type DayCell } from "../../../modules/venues/search.ts";
import { inWorkspace } from "../../../platform/db.ts";
import { Scroll } from "../../../ui/scroll.tsx";
import { day } from "../../../ui/words.ts";
import { teamSession } from "../../session.ts";

const DAYS = 14;
const PARTS = ["morning", "afternoon", "evening"];
const LAST_WEEK = 26;

function Cell({ cell }: { cell: DayCell }) {
  return (
    <td>
      <div className="cell">
        {PARTS.map((part) => {
          const b = cell.bookings.find((x) => x.part === part || (x.part === "full_day" && part !== "evening"));
          if (!b) return <span key={part} className="slot" data-state="free" />;
          if (b.part === "full_day" && part === "afternoon") return null;
          return (
            <Link
              key={part}
              href={`/desk/bookings/${b.id}`}
              className="slot"
              data-state={b.status === "held" ? "held" : "booked"}
              data-full={b.part === "full_day" || undefined}
              title={`${b.account}, ${b.part.replace("_", " ")}, ${b.status}`}
            >
              <span className="sr">
                {b.account}, {b.part.replace("_", " ")}, {b.status}
              </span>
            </Link>
          );
        })}
      </div>
    </td>
  );
}

export default async function Calendar({ searchParams }: { searchParams: Promise<{ week?: string }> }) {
  const { workspace } = await teamSession();
  const week = Math.min(LAST_WEEK, Math.max(0, Math.trunc(Number((await searchParams).week)) || 0));
  const start = new Date();
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7) + week * 7);
  const cells = await inWorkspace(workspace, (tx) => calendar(tx, start.toISOString().slice(0, 10), DAYS));
  const rows = Array.from({ length: cells.length / DAYS }, (_, i) => cells.slice(i * DAYS, (i + 1) * DAYS));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <>
      <div className="heading">
        <h1>Calendar</h1>
        <nav aria-label="Weeks" className="weeks">
          {week > 0 && <Link href={`?week=${Math.max(0, week - 2)}`}>Earlier</Link>}
          {week < LAST_WEEK && <Link href={`?week=${Math.min(LAST_WEEK, week + 2)}`}>Later</Link>}
        </nav>
      </div>
      <p className="legend">
        <span className="slot" data-state="booked" /> booked <span className="slot" data-state="held" /> held{" "}
        <span className="slot" data-state="free" /> free. From top to bottom: morning, afternoon, evening.
      </p>
      <Scroll label="Calendar">
        <table className="calendar">
          <thead>
            <tr>
              <th scope="col">Room</th>
              {rows[0]?.map((c) => (
                <th key={c.day} scope="col" data-today={c.day === today || undefined}>
                  {day(c.day, "short").replace(",", "")}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(
              (row) =>
                row[0] && (
                  <tr key={row[0].roomId} data-brand={row[0].brandId}>
                    <th scope="row">
                      {row[0].room}
                      <small>
                        {row[0].venue}, {row[0].city}
                      </small>
                    </th>
                    {row.map((c) => (
                      <Cell key={c.day} cell={c} />
                    ))}
                  </tr>
                ),
            )}
          </tbody>
        </table>
      </Scroll>
    </>
  );
}
