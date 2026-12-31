"use client";

import { useEffect, useState } from "react";
import { newAgentToken } from "../app/actions.ts";
import { ActionForm } from "./form.tsx";

function Command({ token }: { token: string }) {
  const [origin, setOrigin] = useState("https://…");
  const [copied, setCopied] = useState(false);
  useEffect(() => setOrigin(window.location.origin), []);
  const command = `claude mcp add --transport http holdfast ${origin}/api/mcp --header "Authorization: Bearer ${token}"`;
  return (
    <>
      <p>Run this in a terminal. The pass works for eight hours, and only for your copy.</p>
      <pre>
        <code>{command}</code>
      </pre>
      <button type="button" onClick={() => navigator.clipboard.writeText(command).then(() => setCopied(true))}>
        {copied ? "Copied" : "Copy"}
      </button>
    </>
  );
}

export function AgentPass() {
  return (
    <ActionForm action={newAgentToken} result={(outcome) => outcome.token && <Command token={outcome.token} />}>
      <button className="main">Create a pass</button>
    </ActionForm>
  );
}
