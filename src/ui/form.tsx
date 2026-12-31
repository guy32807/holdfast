"use client";

import { type ReactNode, useActionState } from "react";
import type { Outcome } from "../app/actions.ts";

type Action = (previous: Outcome, form: FormData) => Promise<Outcome>;

/** A form that says what happened, aloud too. Works before the scripts have loaded. */
export function ActionForm({
  action,
  children,
  className,
  result,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  result?: (outcome: Outcome) => ReactNode;
}) {
  const [outcome, run, pending] = useActionState(action, {});
  return (
    <form action={run} className={className} aria-busy={pending}>
      <fieldset disabled={pending}>{children}</fieldset>
      <p className="outcome" role="status" data-kind={outcome.error ? "error" : "done"}>
        {pending ? "Working…" : (outcome.error ?? outcome.done)}
      </p>
      {!pending && result?.(outcome)}
    </form>
  );
}
