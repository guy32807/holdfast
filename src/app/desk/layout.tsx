import type { Metadata } from "next";
import { after } from "next/server";
import { deliverDue } from "../../modules/integrations/outbox.ts";
import { DeskNav } from "../../ui/desk-nav.tsx";
import { SignIn } from "../../ui/sign-in.tsx";
import { teamSession } from "../session.ts";

export const metadata: Metadata = { title: "Team desk", robots: { index: false } };

export default async function Desk({ children }: { children: React.ReactNode }) {
  const { person, workspace } = await teamSession();
  // Free hosting has a clock that turns once a day. A look at the desk gives waiting messages an extra chance.
  after(() => deliverDue({ workspace }));
  return (
    <>
      <header className="top desk">
        <DeskNav />
        <SignIn label="Working as" current={person.id} />
      </header>
      <main id="main" className="desk">
        {children}
      </main>
    </>
  );
}
