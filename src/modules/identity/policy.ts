import { DomainError } from "../../platform/errors.ts";

export type BrandId = "assembly" | "linden" | "atelier";
export type Person =
  | { id: string; name: string; role: "client" | "finance" | "operations" | "agent" }
  | { id: string; name: string; role: "sales"; brand: BrandId };

export const CLIENT: Person = { id: "client", name: "Client", role: "client" };
export const AGENT: Person = { id: "agent", name: "AI agent", role: "agent" };
export const TEAM: (Person & { does: string })[] = [
  { id: "maya", name: "Maya", role: "sales", brand: "assembly", does: "Sales, Assembly Row" },
  { id: "jonas", name: "Jonas", role: "sales", brand: "linden", does: "Sales, The Linden Rooms" },
  { id: "ines", name: "Ines", role: "sales", brand: "atelier", does: "Sales, Atelier Nine" },
  { id: "priya", name: "Priya", role: "finance", does: "Finance" },
  { id: "sam", name: "Sam", role: "operations", does: "Operations" },
];

/** What is being acted on: the brand that owns the room, and the brand the client wrote to. */
export interface Subject {
  hostBrand?: string;
  askedBrand?: string;
}

const isSales = (p: Person) => p.role === "sales" || p.role === "operations";
const speaksFor = (p: Person, brand: string | undefined) => p.role === "operations" || (p.role === "sales" && p.brand === brand);

/** Every permission in one place. The name of each rule is what the code asks for. */
const RULES = {
  "desk.view": (p) => p.role !== "client" && p.role !== "agent",
  "brief.correct": (p) => isSales(p),
  "hold.place": (p) => isSales(p) || p.role === "client",
  "hold.release": (p, s) => speaksFor(p, s.hostBrand) || speaksFor(p, s.askedBrand),
  // Any brand can hold a sister brand's room for a client. Only the team that will run the event can promise it.
  "booking.confirm": (p, s) => speaksFor(p, s.hostBrand),
  "booking.cancel": (p, s) => speaksFor(p, s.hostBrand),
  "proposal.make": (p) => p.role === "agent" || isSales(p),
  "proposal.decide": (p) => isSales(p),
  "payment.record": (p) => p.role === "finance" || p.role === "operations",
  "sync.manage": (p) => p.role === "operations" || p.role === "finance",
  "agent.connect": (p) => p.role === "operations" || p.role === "sales",
} satisfies Record<string, (person: Person, subject: Subject) => boolean>;
export type Action = keyof typeof RULES;

export function can(person: Person, action: Action, subject: Subject = {}): boolean {
  return RULES[action](person, subject);
}

export function mustBeAllowed(person: Person, action: Action, subject: Subject = {}): void {
  if (!can(person, action, subject)) {
    throw new DomainError(
      "not_allowed",
      action.startsWith("booking.") && person.role === "sales"
        ? "Only the brand that runs this room can do that."
        : `${person.name} isn't allowed to do that.`,
    );
  }
}
