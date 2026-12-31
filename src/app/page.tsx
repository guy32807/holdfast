import Link from "next/link";
import { examples } from "../modules/identity/workspace.ts";
import { EnquiryForm } from "../ui/enquiry-form.tsx";
import { SignIn } from "../ui/sign-in.tsx";
import { currentSession } from "./session.ts";

const NIGHT: { room: string; brand: string; days: string }[] = [
  { room: "The Forum", brand: "assembly", days: "ccchccc" },
  { room: "Gallery", brand: "assembly", days: "cc.cc.c" },
  { room: "Lecture Room", brand: "linden", days: "c.h..c." },
  { room: "Studio Floor", brand: "atelier", days: ".cc..hc" },
];
const WORD: Record<string, string> = { c: "booked", h: "held", ".": "free" };

export default async function Home() {
  const session = await currentSession();
  const onDesk = session && session.person.role !== "client";
  return (
    <>
      <header className="top">
        <Link href="/" className="name">
          Holdfast
        </Link>
        <nav aria-label="Main">
          <a href="#desk">Team desk</a>
          <a href="https://github.com/guy32807/holdfast">Code</a>
        </nav>
      </header>
      <main id="main" className="home">
        <section className="hero">
          <div>
            <h1>One enquiry. Every room in the group.</h1>
            <p className="lead">
              A client writes to one brand. It's full that day, and the booking leaves the group, although a sister house four blocks away
              has the right room. Holdfast looks in all of them.
            </p>
          </div>
          <table className="week">
            <caption>New York, one week. Assembly Row is full on Thursday; two sister houses aren't.</caption>
            <thead>
              <tr>
                <th scope="col">Room</th>
                {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                  <th key={`${d}${i + 1}`} scope="col" data-today={i === 3 || undefined}>
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {NIGHT.map((r) => (
                <tr key={r.room} data-brand={r.brand}>
                  <th scope="row">{r.room}</th>
                  {[...r.days].map((d, i) => (
                    <td key={`${r.room}${i + 1}`} data-today={i === 3 || undefined}>
                      <span className="slot" data-state={WORD[d]}>
                        <span className="sr">{WORD[d]}</span>
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section aria-labelledby="enquire">
          <h2 id="enquire">Write as a client</h2>
          <EnquiryForm examples={examples()} />
        </section>

        <section id="desk" className="desk-door">
          <div>
            <h2>Or work as the team</h2>
            <p>
              Sales, finance and operations each see and may do different things.{" "}
              {onDesk ? "You are signed in already." : "No password: this is a demo."}
            </p>
            {onDesk && (
              <p>
                <Link href="/desk">Back to the desk</Link>
              </p>
            )}
          </div>
          <SignIn label="Who do you want to be?" current={onDesk ? session.person.id : undefined} />
        </section>
      </main>
    </>
  );
}
