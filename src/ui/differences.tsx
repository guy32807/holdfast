"use client";

import { compare, repairOrder } from "../app/actions.ts";
import { money } from "../modules/bookings/pricing.ts";
import { ActionForm } from "./form.tsx";

export function CompareBooks() {
  return (
    <div className="compare">
      <ActionForm
        action={compare}
        result={(outcome) =>
          outcome.differences?.length ? (
            <table className="list">
              <thead>
                <tr>
                  <th scope="col">Booking</th>
                  <th scope="col">Ours</th>
                  <th scope="col">NetSuite</th>
                  <th scope="col">Problem</th>
                </tr>
              </thead>
              <tbody>
                {outcome.differences.map((d) => (
                  <tr key={d.bookingId}>
                    <th scope="row">{d.reference}</th>
                    <td>{money(d.oursCents, d.currency)}</td>
                    <td>{d.theirsCents === null ? "none" : money(d.theirsCents, d.currency)}</td>
                    <td>{d.what}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null
        }
      >
        <button className="main">Compare the books</button>
      </ActionForm>
    </div>
  );
}

export function RepairAll({ bookings }: { bookings: { id: string; reference: string }[] }) {
  return bookings.length === 0 ? null : (
    <ActionForm action={repairOrder}>
      <label>
        Send a booking to NetSuite again
        <select name="id">
          {bookings.map((b) => (
            <option key={b.id} value={b.id}>
              {b.reference}
            </option>
          ))}
        </select>
      </label>
      <button>Send again</button>
    </ActionForm>
  );
}
