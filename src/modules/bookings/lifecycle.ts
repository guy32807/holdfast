import { DomainError } from "../../platform/errors.ts";

export type Status = "held" | "confirmed" | "released" | "cancelled";
export type Step = "confirm" | "release" | "expire" | "cancel";

const STEPS: Record<Step, { from: Status; to: Status }> = {
  confirm: { from: "held", to: "confirmed" },
  release: { from: "held", to: "released" },
  expire: { from: "held", to: "released" },
  cancel: { from: "confirmed", to: "cancelled" },
};

/** The only ways a booking can change. A released or cancelled booking stays as it is; book again instead. */
export function next(status: Status, step: Step): Status {
  const rule = STEPS[step];
  if (rule.from !== status) {
    throw new DomainError("wrong_state", `This booking is ${status}, so it can't ${step === "expire" ? "expire" : `be ${rule.to}`}.`);
  }
  return rule.to;
}
