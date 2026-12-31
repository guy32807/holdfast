import { z } from "zod";
import { inWorkspace, one, type Tx } from "../../platform/db.ts";
import { DomainError } from "../../platform/errors.ts";
import { mustBeAllowed, type Person } from "../identity/policy.ts";
import { type Brief, FIELD_NAMES, FIELDS, type Field, type Reader } from "./brief.ts";
import { readBrief } from "./read.ts";

export interface Enquiry {
  id: string;
  accountId: string;
  account: string;
  contact: string;
  brandId: string;
  brand: string;
  body: string;
  brief: Brief;
  reader: string;
  createdAt: Date;
  /** The best thing that has happened to it so far. */
  status: "new" | "held" | "confirmed";
  proposals: number;
}

const SELECT = `select e.id, e.account_id as "accountId", a.name as account, e.contact, e.brand_id as "brandId", b.name as brand,
    e.body, e.brief, e.reader, e.created_at as "createdAt",
    case when exists (select from bookings k where k.enquiry_id = e.id and k.status = 'confirmed') then 'confirmed'
         when exists (select from bookings k where k.enquiry_id = e.id and k.status = 'held' and k.hold_expires_at > now()) then 'held'
         else 'new' end as status,
    (select count(*)::int from proposals p where p.enquiry_id = e.id and p.status = 'open') as proposals
  from enquiries e join accounts a on a.id = e.account_id join brands b on b.id = e.brand_id`;

const isId = (id: string) => z.uuid().safeParse(id).success;

export const getEnquiry = async (tx: Tx, id: string) => (isId(id) ? one(tx.query<Enquiry>(`${SELECT} where e.id = $1`, [id])) : undefined);
export const listEnquiries = (tx: Tx) => tx.query<Enquiry>(`${SELECT} order by e.created_at desc limit 50`);

export const NewEnquiry = z.object({
  company: z.string().trim().min(2, "Please tell us your company's name.").max(80),
  contact: z.string().trim().min(2, "Please tell us your name.").max(80),
  brand: z.enum(["assembly", "linden", "atelier"]),
  body: z.string().trim().min(10, "Please describe your event in a sentence or two.").max(4000, "Please keep it under 4,000 characters."),
});

const MOST_PER_WORKSPACE = 60;
export const today = () => new Date().toISOString().slice(0, 10);

export async function createEnquiry(workspace: string, input: z.infer<typeof NewEnquiry>, reader?: Reader): Promise<string> {
  // The model may take seconds. It runs before the transaction, so no lock or connection waits for it.
  const { brief, reader: used } = await readBrief(input.body, today(), reader);
  return inWorkspace(workspace, async (tx) => {
    const count = await one(tx.query<{ n: number }>("select count(*)::int as n from enquiries"));
    if ((count?.n ?? 0) >= MOST_PER_WORKSPACE)
      throw new DomainError("too_many", "This demo is full. Start a fresh one from the first page.");
    await tx.query("insert into accounts (workspace_id, name) values ($1, $2) on conflict (workspace_id, name) do nothing", [
      workspace,
      input.company,
    ]);
    const row = await one(
      tx.query<{ id: string }>(
        `insert into enquiries (workspace_id, account_id, contact, brand_id, body, brief, reader)
       select $1, a.id, $3, $4, $5, $6, $7 from accounts a where a.name = $2 returning id`,
        [workspace, input.company, input.contact, input.brand, input.body, JSON.stringify(brief), used],
      ),
    );
    return (row as { id: string }).id;
  });
}

/**
 * A person puts a fact right. The old value is kept next to the new one, because the share of facts that
 * people have to change is the measure of the reader in real use.
 */
export async function correctBrief(
  tx: Tx,
  workspace: string,
  person: Person,
  id: string,
  changes: Partial<Record<Field, unknown>>,
): Promise<number> {
  mustBeAllowed(person, "brief.correct");
  const row = await one(tx.query<{ brief: Brief; reader: string }>("select brief, reader from enquiries where id = $1 for update", [id]));
  if (!row) throw new DomainError("not_found", "That enquiry doesn't exist.");
  const brief: Record<string, unknown> = { ...row.brief };
  let changed = 0;
  for (const field of FIELD_NAMES) {
    if (!(field in changes)) continue;
    const was = row.brief[field]?.value ?? null;
    let became: unknown = null;
    const wanted = changes[field];
    if (wanted !== null && wanted !== "" && !(Array.isArray(wanted) && wanted.length === 0)) {
      const parsed = FIELDS[field].safeParse(wanted);
      if (!parsed.success) throw new DomainError("bad_value", `Please check the field "${LABELS[field]}".`);
      became = parsed.data;
    }
    if (JSON.stringify(sorted(was)) === JSON.stringify(sorted(became))) continue;
    if (became === null) delete brief[field];
    else brief[field] = { value: became, quote: null, from: "person" };
    await tx.query(
      `insert into corrections (workspace_id, enquiry_id, reader, field, was, became, corrected_by) values ($1, $2, $3, $4, $5, $6, $7)`,
      [workspace, id, row.reader, field, JSON.stringify(was), JSON.stringify(became), person.name],
    );
    changed++;
  }
  if (changed) await tx.query("update enquiries set brief = $2 where id = $1", [id, JSON.stringify(brief)]);
  return changed;
}

const sorted = (value: unknown) => (Array.isArray(value) ? [...value].sort() : value);

export const LABELS: Record<Field, string> = {
  date: "Date",
  days: "Days",
  dayPart: "Time of day",
  guests: "Guests",
  layout: "Layout",
  city: "City",
  budget: "Budget",
  needs: "Needs",
};
