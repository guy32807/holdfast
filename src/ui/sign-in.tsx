import { signIn } from "../app/actions.ts";
import { TEAM } from "../modules/identity/policy.ts";
import { ActionForm } from "./form.tsx";

export function SignIn({ current, enquiry, label }: { current?: string; enquiry?: string; label: string }) {
  return (
    <ActionForm action={signIn} className="signin">
      {enquiry && <input type="hidden" name="enquiry" value={enquiry} />}
      <label>
        <span>{label}</span>
        <select name="person" defaultValue={current ?? "maya"} key={current}>
          {TEAM.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.does}
            </option>
          ))}
        </select>
      </label>
      <button>{current ? "Switch" : "Open the desk"}</button>
    </ActionForm>
  );
}
