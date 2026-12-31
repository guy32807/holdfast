import { price } from "../bookings/pricing.ts";
import type { Layout, Need, Request } from "../briefs/brief.ts";

export interface Room {
  id: string;
  name: string;
  venue: string;
  city: string;
  currency: string;
  brandId: string;
  brand: string;
  theatre: number;
  cabaret: number;
  standing: number;
  dayRateCents: number;
  cateringCents: number;
  features: string[];
}
export interface Candidate extends Room {
  /** Taken by a hold or a booking at the asked time. */
  taken: boolean;
  /** Other dates close by when the same slot is free. Only looked up for taken rooms. */
  otherDates: string[];
}
export interface Match {
  room: Candidate;
  seats: number;
  roomCents: number;
  cateringCents: number;
  totalCents: number;
  score: number;
  sisterBrand: boolean;
  reasons: string[];
  gaps: string[];
}

const NEED_LABEL: Record<Exclude<Need, "catering">, string> = {
  streaming: "live streaming",
  step_free: "step-free access",
  breakout: "breakout rooms",
  daylight: "daylight",
};

const seatsFor = (room: Room, layout: Layout) => room[layout];

/**
 * Ranks the rooms that are big enough. Every point has a reason that the team can read out to a client,
 * which is why this is arithmetic and not a model.
 */
export function rank(candidates: Candidate[], request: Request, askedBrand: string): { free: Match[]; taken: Match[]; tooSmall: number } {
  const big = candidates.filter((room) => seatsFor(room, request.layout) >= request.guests);
  const matches = big.map((room) => judge(room, request, askedBrand)).sort((a, b) => b.score - a.score || a.totalCents - b.totalCents);
  return {
    free: matches.filter((m) => !m.room.taken),
    taken: matches.filter((m) => m.room.taken),
    tooSmall: candidates.length - big.length,
  };
}

function judge(room: Candidate, request: Request, askedBrand: string): Match {
  const seats = seatsFor(room, request.layout);
  const cost = price({
    ...request,
    dayRateCents: room.dayRateCents,
    cateringCents: room.cateringCents,
    catering: request.needs.includes("catering"),
  });
  const reasons: string[] = [];
  const gaps: string[] = [];
  let score = 0;

  const filled = request.guests / seats;
  score += Math.round(filled * 40);
  if (filled >= 0.6) reasons.push(`Right size: ${request.guests} of ${seats} places`);
  else gaps.push(`Large for the group: ${request.guests} of ${seats} places`);

  if (request.budgetCents !== null) {
    if (cost.totalCents <= request.budgetCents) {
      score += 25;
      reasons.push("Within budget");
    } else {
      const over = Math.ceil((100 * (cost.totalCents - request.budgetCents)) / request.budgetCents);
      score -= Math.min(25, over);
      gaps.push(`${over}% over budget`);
    }
  }

  for (const need of request.needs) {
    if (need === "catering") continue;
    if (room.features.includes(need)) {
      score += 10;
      reasons.push(`Has ${NEED_LABEL[need]}`);
    } else {
      // Someone who needs step-free access can't use the room at all without it.
      score -= need === "step_free" ? 100 : 10;
      gaps.push(`No ${NEED_LABEL[need]}`);
    }
  }

  const sisterBrand = room.brandId !== askedBrand;
  if (!sisterBrand) score += 5;
  return { room, seats, ...cost, score, sisterBrand, reasons, gaps };
}
