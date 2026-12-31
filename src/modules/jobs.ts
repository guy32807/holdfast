import { asSystem } from "../platform/db.ts";
import { log } from "../platform/log.ts";
import { releaseExpired } from "./bookings/bookings.ts";
import { closeOldWorkspaces } from "./identity/workspace.ts";
import { deliverDue } from "./integrations/outbox.ts";

/** One turn of the clock. Each step finds its own work, so a missed or doubled turn does no harm. */
export async function tick(): Promise<{ closed: number; expired: number; sent: number; failed: number }> {
  const closed = await asSystem(closeOldWorkspaces);
  const expired = await asSystem(releaseExpired);
  const { sent, failed } = await deliverDue({ limit: 100 });
  log("info", "clock.tick", { closed, expired, sent, failed });
  return { closed, expired, sent, failed };
}
