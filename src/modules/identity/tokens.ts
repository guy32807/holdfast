import { jwtVerify, SignJWT } from "jose";
import { secretFor } from "../../platform/env.ts";
import { CLIENT, type Person, TEAM } from "./policy.ts";

export interface Session {
  workspace: string;
  person: Person;
}

const key = (use: "session" | "agent") => new TextEncoder().encode(secretFor(use));
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

async function sign(use: "session" | "agent", workspace: string, subject: string, lifetime: string): Promise<string> {
  return new SignJWT({ ws: workspace })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(subject)
    .setAudience(use)
    .setIssuedAt()
    .setExpirationTime(lifetime)
    .sign(key(use));
}

async function open(use: "session" | "agent", token: string) {
  try {
    const { payload } = await jwtVerify(token, key(use), { audience: use, algorithms: ["HS256"] });
    return typeof payload.ws === "string" && UUID.test(payload.ws) ? { workspace: payload.ws, subject: payload.sub } : null;
  } catch {
    return null;
  }
}

export const signSession = (workspace: string, person: string) => sign("session", workspace, person, "2d");

export async function openSession(token: string | undefined): Promise<Session | null> {
  const claims = token ? await open("session", token) : null;
  if (!claims) return null;
  const person = claims.subject === CLIENT.id ? CLIENT : TEAM.find((p) => p.id === claims.subject);
  return person ? { workspace: claims.workspace, person } : null;
}

/** A pass for one agent, one workspace, one working day. */
export const signAgentToken = (workspace: string) => sign("agent", workspace, "agent", "8h");

export async function openAgentToken(header: string | null): Promise<string | null> {
  const token = header?.match(/^Bearer (.+)$/i)?.[1];
  return token ? ((await open("agent", token))?.workspace ?? null) : null;
}
