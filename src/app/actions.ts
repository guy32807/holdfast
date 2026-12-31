"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { decide } from "../modules/agents/proposals.ts";
import { changeBooking, getBooking, placeHold } from "../modules/bookings/bookings.ts";
import { FIELD_NAMES, type Field, NEEDS, toRequest } from "../modules/briefs/brief.ts";
import { correctBrief, createEnquiry, getEnquiry, NewEnquiry } from "../modules/briefs/enquiries.ts";
import { CLIENT, mustBeAllowed, TEAM } from "../modules/identity/policy.ts";
import { type Session, signAgentToken } from "../modules/identity/tokens.ts";
import { runPipeline } from "../modules/insights/pipeline.ts";
import { SendError } from "../modules/integrations/adapters.ts";
import { deliverDue, retryNow } from "../modules/integrations/outbox.ts";
import { type Difference, meddle, reconcile, repair } from "../modules/integrations/reconcile.ts";
import { receivePayment, signWebhook } from "../modules/integrations/webhook.ts";
import { inWorkspace, one } from "../platform/db.ts";
import { DomainError } from "../platform/errors.ts";
import { log } from "../platform/log.ts";
import { currentSession, enterAs } from "./session.ts";

export interface Outcome {
  error?: string;
  done?: string;
  token?: string;
  differences?: Difference[];
}

const ID = z.uuid();
const id = (form: FormData, name = "id") => {
  const parsed = ID.safeParse(form.get(name));
  if (!parsed.success) throw new DomainError("bad_request", "That link is no longer valid.");
  return parsed.data;
};

/** What every button goes through: who is it, do the work, send the messages afterwards, say what went wrong. */
async function act(name: string, work: (session: Session) => Promise<Outcome>): Promise<Outcome> {
  try {
    const session = await currentSession();
    if (!session) throw new DomainError("no_session", "Your demo has ended. Start again from the first page.");
    const outcome = await work(session);
    // Runs after the answer is out, so nobody waits for Salesforce.
    after(() => deliverDue({ workspace: session.workspace }));
    revalidatePath("/", "layout");
    return outcome;
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    const trace = randomUUID().slice(0, 8);
    log("error", "action.failed", { action: name, trace, kind: (error as Error).name, code: (error as { code?: string }).code });
    return { error: `Something went wrong on our side. Nothing was changed. (${trace})` };
  }
}

export async function enquire(_: Outcome, form: FormData): Promise<Outcome> {
  const parsed = NewEnquiry.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  let enquiry: string;
  try {
    enquiry = await createEnquiry(await enterAs(CLIENT.id), parsed.data);
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    log("error", "enquire.failed", { kind: (error as Error).name });
    return { error: "We couldn't save your enquiry. Please try again." };
  }
  redirect(`/enquiry/${enquiry}`);
}

export async function signIn(_: Outcome, form: FormData): Promise<Outcome> {
  const person = TEAM.find((p) => p.id === form.get("person"));
  if (!person) return { error: "Choose who you want to be." };
  try {
    await enterAs(person.id);
  } catch (error) {
    if (error instanceof DomainError) return { error: error.message };
    throw error;
  }
  const to = ID.safeParse(form.get("enquiry"));
  redirect(to.success ? `/desk/enquiries/${to.data}` : "/desk");
}

export async function hold(_: Outcome, form: FormData): Promise<Outcome> {
  return act("hold", async ({ workspace, person }) => {
    const enquiryId = id(form, "enquiry");
    return inWorkspace(workspace, async (tx) => {
      const e = await getEnquiry(tx, enquiryId);
      const request = e && toRequest(e.brief);
      if (!request) throw new DomainError("incomplete", "We need a date, a city and a number of guests first.");
      const booking = await placeHold(tx, workspace, person, {
        enquiryId: e.id,
        accountId: e.accountId,
        askedBrand: e.brandId,
        roomId: String(form.get("room")),
        request,
      });
      return { done: `${booking.room} is held under ${booking.reference}.` };
    });
  });
}

export async function moveBooking(_: Outcome, form: FormData): Promise<Outcome> {
  return act("move", async ({ workspace, person }) => {
    const step = z.enum(["confirm", "release", "cancel"]).parse(form.get("step"));
    await inWorkspace(workspace, (tx) => changeBooking(tx, workspace, person, id(form), step));
    return {};
  });
}

export async function correct(_: Outcome, form: FormData): Promise<Outcome> {
  return act("correct", async ({ workspace, person }) => {
    const changes: Partial<Record<Field, unknown>> = {};
    for (const field of FIELD_NAMES) {
      if (field === "needs") changes.needs = NEEDS.filter((n) => form.get(`need-${n}`) === "on");
      else if (field === "guests" || field === "days" || field === "budget")
        changes[field] = form.get(field) ? Number(form.get(field)) : null;
      else changes[field] = form.get(field) || null;
    }
    const n = await inWorkspace(workspace, (tx) => correctBrief(tx, workspace, person, id(form), changes));
    return { done: n ? `Saved ${n} ${n === 1 ? "change" : "changes"}.` : "Nothing to change." };
  });
}

export async function decideProposal(_: Outcome, form: FormData): Promise<Outcome> {
  return act("decide", async ({ workspace, person }) => {
    const booking = await inWorkspace(workspace, (tx) => decide(tx, workspace, person, id(form), form.get("answer") === "accept"));
    return { done: booking ? `${booking.room} is held under ${booking.reference}.` : "Declined." };
  });
}

export async function pay(_: Outcome, form: FormData): Promise<Outcome> {
  return act("pay", async ({ workspace, person }) => {
    mustBeAllowed(person, "payment.record");
    const booking = await inWorkspace(workspace, (tx) => getBooking(tx, id(form)));
    if (booking?.status !== "confirmed" || booking.paidCents >= booking.totalCents)
      throw new DomainError("not_due", "There is nothing to pay on this booking.");
    // The demo plays NetSuite here: a signed request that goes through the same door as a real one.
    const body = JSON.stringify({
      messageId: `invoice-${booking.id}`,
      type: "invoice.paid",
      bookingId: booking.id,
      amountCents: booking.totalCents - booking.paidCents,
    });
    const answer = await receivePayment(
      new Request("https://holdfast.internal/api/webhooks/netsuite", {
        method: "POST",
        body,
        headers: { "x-holdfast-signature": signWebhook(body) },
      }),
    );
    if (!answer.ok) throw new Error(`webhook answered ${answer.status}`);
    return {};
  });
}

const managing = (name: string, work: (workspace: string, form: FormData, actor: string) => Promise<Outcome>) => (form: FormData) =>
  act(name, async ({ workspace, person }) => {
    mustBeAllowed(person, "sync.manage");
    return work(workspace, form, person.name);
  });

export async function setOutage(_: Outcome, form: FormData): Promise<Outcome> {
  return managing("outage", (workspace, f) =>
    inWorkspace(workspace, async (tx) => {
      const system = z.enum(["salesforce", "netsuite"]).parse(f.get("system"));
      await tx.query(
        f.get("down") === "yes"
          ? "insert into sim.outages (workspace_id, system) values ($1, $2) on conflict do nothing"
          : "delete from sim.outages where workspace_id = $1 and system = $2",
        [workspace, system],
      );
      return {};
    }),
  )(form);
}

export async function retry(_: Outcome, form: FormData): Promise<Outcome> {
  return managing("retry", async (workspace) => {
    await inWorkspace(workspace, retryNow);
    const { sent, failed } = await deliverDue({ workspace, limit: 50 });
    return failed ? { error: `${sent} sent, ${failed} failed again.` } : { done: `${sent} sent.` };
  })(form);
}

export async function compare(_: Outcome, form: FormData): Promise<Outcome> {
  return managing("compare", async (workspace) => {
    const { checked, differences } = await reconcile(workspace).catch((error) => {
      if (!(error instanceof SendError)) throw error;
      throw new DomainError("down", "NetSuite can't be reached, so there is nothing to compare with.");
    });
    if (!checked) return { done: "NetSuite has no orders yet. Confirm a booking first." };
    return { differences, done: differences.length ? undefined : `${checked} ${checked === 1 ? "order matches" : "orders match"}.` };
  })(form);
}

export async function changeByHand(_: Outcome, form: FormData): Promise<Outcome> {
  return managing("meddle", async (workspace) => {
    if (!(await meddle(workspace))) throw new DomainError("none", "NetSuite has no orders yet. Confirm a booking first.");
    return { done: "Someone took 500 off an order. Now compare the books." };
  })(form);
}

export async function repairOrder(_: Outcome, form: FormData): Promise<Outcome> {
  return managing("repair", async (workspace, f, actor) => {
    const booking = id(f);
    const known = await inWorkspace(workspace, (tx) => one(tx.query("select 1 from bookings where id = $1", [booking])));
    if (!known) throw new DomainError("not_found", "That booking doesn't exist.");
    await repair(workspace, booking, actor);
    return { done: "Sent again." };
  })(form);
}

export async function refreshNumbers(): Promise<Outcome> {
  return act("pipeline", async ({ workspace, person }) => {
    mustBeAllowed(person, "desk.view");
    const run = await runPipeline(workspace);
    return run.ok
      ? {
          done: `${run.rowsChanged} changed ${run.rowsChanged === 1 ? "row" : "rows"} loaded, ${run.scoresSent} account stages queued for Salesforce.`,
        }
      : { error: "A check failed, so nothing was sent on." };
  });
}

export async function newAgentToken(): Promise<Outcome> {
  return act("token", async ({ workspace, person }) => {
    mustBeAllowed(person, "agent.connect");
    return { token: await signAgentToken(workspace) };
  });
}
