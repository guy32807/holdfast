import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { CLIENT, can } from "../modules/identity/policy.ts";
import { openSession, type Session, signSession } from "../modules/identity/tokens.ts";
import { openWorkspace } from "../modules/identity/workspace.ts";
import { asSystem } from "../platform/db.ts";

const NAME = "holdfast";

export async function currentSession(): Promise<Session | null> {
  const session = await openSession((await cookies()).get(NAME)?.value);
  if (!session) return null;
  // A demo copy is deleted after two days, while the browser may still remember it.
  const alive = await asSystem((tx) => tx.query("select 1 from workspaces where id = $1", [session.workspace]));
  return alive.length ? session : null;
}

/** Only for actions: changes who the visitor is, and opens a workspace if there is none yet. */
export async function enterAs(person: string): Promise<string> {
  const workspace = (await currentSession())?.workspace ?? (await openWorkspace());
  (await cookies()).set(NAME, await signSession(workspace, person), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.INSECURE_COOKIE,
    path: "/",
    maxAge: 2 * 86_400,
  });
  return workspace;
}

/** Every page of the team's desk calls this itself. A check in the shared layout alone could be stepped around. */
export async function teamSession(): Promise<Session> {
  const session = await currentSession();
  if (!session || !can(session.person, "desk.view")) redirect("/");
  return session;
}

export async function anySession(): Promise<Session> {
  return (await currentSession()) ?? notFound();
}

export { CLIENT };
