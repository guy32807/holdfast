import Link from "next/link";
import { decideProposal } from "../app/actions.ts";
import type { Proposal } from "../modules/agents/proposals.ts";
import { ActionForm } from "./form.tsx";

export function Proposals({ list, canDecide, linked = true }: { list: Proposal[]; canDecide: boolean; linked?: boolean }) {
  return (
    <ul className="proposals">
      {list.map((p) => (
        <li key={p.id} data-brand={p.brandId}>
          <p>
            <strong>
              {p.proposedBy} suggests {p.room}, {p.venue}
            </strong>
            {linked && (
              <>
                {" "}
                for <Link href={`/desk/enquiries/${p.enquiryId}`}>{p.account}</Link>
              </>
            )}
          </p>
          <p>{p.reason}</p>
          {canDecide && (
            <ActionForm action={decideProposal}>
              <input type="hidden" name="id" value={p.id} />
              <button name="answer" value="accept" className="main">
                Hold it
              </button>
              <button name="answer" value="decline">
                Decline
              </button>
            </ActionForm>
          )}
        </li>
      ))}
    </ul>
  );
}
