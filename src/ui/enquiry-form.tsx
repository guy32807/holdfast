"use client";

import { useActionState, useRef, useState } from "react";
import { enquire } from "../app/actions.ts";

export interface Example {
  label: string;
  company: string;
  contact: string;
  brand: string;
  body: string;
}

export function EnquiryForm({ examples }: { examples: Example[] }) {
  const [outcome, run, pending] = useActionState(enquire, {});
  const [value, setValue] = useState<Omit<Example, "label">>({ company: "", contact: "", brand: "assembly", body: "" });
  const box = useRef<HTMLTextAreaElement>(null);
  const set = (name: keyof typeof value) => (e: { target: { value: string } }) => setValue({ ...value, [name]: e.target.value });
  return (
    <form action={run} className="enquire" aria-busy={pending}>
      <div className="examples">
        <span id="try">Try an example:</span>
        {examples.map((x) => (
          <button
            key={x.label}
            type="button"
            className="quiet"
            onClick={() => {
              setValue(x);
              box.current?.focus();
            }}
          >
            {x.label}
          </button>
        ))}
      </div>
      <label className="wide">
        Tell us about your event, in your own words
        <textarea
          ref={box}
          name="body"
          rows={6}
          required
          minLength={10}
          maxLength={4000}
          value={value.body}
          onChange={set("body")}
          placeholder="How many people, when, where, and what should the day feel like?"
        />
      </label>
      <div className="row">
        <label>
          Company
          <input name="company" required minLength={2} maxLength={80} value={value.company} onChange={set("company")} autoComplete="off" />
        </label>
        <label>
          Your first name
          <input name="contact" required minLength={2} maxLength={80} value={value.contact} onChange={set("contact")} autoComplete="off" />
        </label>
        <label>
          Which house are you writing to?
          <select name="brand" value={value.brand} onChange={set("brand")}>
            <option value="assembly">Assembly Row</option>
            <option value="linden">The Linden Rooms</option>
            <option value="atelier">Atelier Nine</option>
          </select>
        </label>
      </div>
      <button className="main" disabled={pending}>
        {pending ? "Looking in every house…" : "Find rooms"}
      </button>
      <p className="outcome" role="alert" data-kind="error">
        {outcome.error}
      </p>
      <p className="fine">
        This is a demo with made-up venues. Please don't enter real contact details. Your copy is deleted after two days.
      </p>
    </form>
  );
}
