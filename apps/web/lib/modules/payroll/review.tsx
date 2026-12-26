"use client";

import { useState } from "react";
import type { Records, PayOverride } from "@/lib/shared/workforce/model";
import { eligiblePayTypes, payLabel } from "@/lib/shared/workforce/pay-options";
import { calculate, latestOverride } from "./calculate";
import { changeDayPay, finalizePayroll, refreshPayroll } from "./actions";

const control = "rounded-lg border bg-[var(--md-surface)] p-2";
const button = "rounded-lg bg-[var(--md-primary)] px-4 py-2 text-[var(--md-on-primary)] disabled:opacity-50";
type Props = { month: string; records: Records; update: (next: Records) => void };
type Person = ReturnType<typeof calculate>;
const failed = "Could not confirm this change. Reload the month and check its status before retrying.";

export function MonthReview({
  month,
  records,
  update,
  filtered,
  net,
  count,
}: Props & { filtered: boolean; net: string | null; count: number }) {
  const [review, setReview] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  if (records.closed)
    return (
      <p role="status">
        Finalized · {month} · {new Date(records.closed).toLocaleString("en-GB", { timeZone: "Asia/Colombo" })} ·
        Read only
      </p>
    );
  const ready =
    !!records.version && review === records.version && !filtered && net !== null && !!records.shifts.length;
  async function refresh() {
    setBusy(true);
    try {
      const fresh = await refreshPayroll(month);
      update(fresh);
      setReview(fresh.version ?? "");
      setMessage(fresh.closed ? "" : "Review the refreshed totals for all employees before finalizing.");
    } catch {
      setMessage("Could not refresh payroll. Reload this month.");
      setReview("");
    } finally {
      setBusy(false);
    }
  }
  async function close() {
    if (
      !ready ||
      !window.confirm(
        "Finalize " +
          month +
          " for all " +
          count +
          " employees (net LKR " +
          net +
          ")? This permanently locks work entries, adjustments and day overrides for the month.",
      )
    )
      return;
    setBusy(true);
    try {
      const result = await finalizePayroll(month, review);
      if (result.records) update(result.records);
      else setMessage(result.error);
    } catch {
      setMessage(failed);
    } finally {
      setReview("");
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <span>Open · {month}</span>
      <button type="button" className={control} disabled={busy} onClick={refresh}>
        Refresh &amp; review
      </button>
      <button type="button" className={button} disabled={busy || !ready} onClick={close}>
        Finalize month
      </button>
      <span role="status" className="text-sm">
        {filtered
          ? "Show all employee types to finalize."
          : message || "Review the whole month to enable finalization."}
      </span>
    </div>
  );
}

export function DayReview(props: Props & { person: Person }) {
  const { person, records } = props;
  const [date, setDate] = useState("");
  const selected = person.days.find((d) => d.day === date) ?? person.days[0];
  if (!selected || records.closed) return null;
  return (
    <div className="space-y-3 rounded-xl border p-4 print:hidden">
      <label>
        Review work day{" "}
        <select className={control} value={selected.day} onChange={(event) => setDate(event.target.value)}>
          {person.days.map((d) => (
            <option key={d.day} value={d.day}>
              {d.day} · {d.issue || payLabel(records.payTypes ?? [], d.payType) || d.basis}
            </option>
          ))}
        </select>
      </label>
      <DayChange key={person.id + selected.day + records.version} {...props} selected={selected} />
    </div>
  );
}

function DayChange({
  person,
  records,
  selected,
  month,
  update,
}: Props & { person: Person; selected: Person["days"][number] }) {
  const [type, choose] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { day, group, override } = selected;
  const types = records.payTypes ?? [];
  const options = eligiblePayTypes(types, records.rates, person.id, group, day);
  const ledger = options.find((o) => o.id === type)?.basis === "Ledger";
  const revision = (latestOverride(records, person.id, day)?.revision ?? 0) + 1;
  const proposed: PayOverride = {
    id: "preview",
    worker_id: person.id,
    day,
    pay_type_id: type || null,
    revision,
    reason: "",
    actor_id: "",
    recorded_at: "",
    wage: ledger && amount ? Number(amount) : null,
  };
  const preview = calculate(person, { ...records, overrides: [proposed, ...(records.overrides ?? [])] }).days.find(
    (d) => d.day === day,
  )!;
  const gross = (d: typeof selected) => d.issue || "LKR " + (d.gross / 100).toFixed(2);
  async function submit(form: FormData) {
    setBusy(true);
    try {
      const result = await changeDayPay(month, records.version!, form);
      if (result.records) update(result.records);
      else setMessage(result.error);
    } catch {
      setMessage(failed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>
        Reported · {payLabel(types, selected.reported) ?? "Automatic"} · Applied ·{" "}
        {payLabel(types, selected.payType) ?? "Unresolved"} · {gross(selected)}
      </p>
      {override && <p>Override · {override.reason}</p>}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(new FormData(e.currentTarget));
        }}
      >
        <input type="hidden" name="worker_id" value={person.id} />
        <input type="hidden" name="day" value={day} />
        <input type="hidden" name="revision" value={revision} />
        <label className="grid gap-1">
          Pay type for this day
          <select
            name="pay_type_id"
            required={!override}
            className={control}
            value={type}
            onChange={(e) => {
              choose(e.target.value);
              setAmount("");
            }}
          >
            <option value="">{override ? "Restore reported pay" : "Choose a pay type"}</option>
            {options.map((t) => (
              <option value={t.id} key={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        {ledger && (
          <label className="grid gap-1">
            Day wage (LKR)
            <input
              className={control}
              type="number"
              step=".01"
              min="0"
              max="999999999"
              name="wage"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
        )}
        <label className="grid grow gap-1">
          Reason
          <input className={control} name="reason" required maxLength={500} />
        </label>
        <button
          className={button}
          disabled={busy || !records.version || (!type && !override) || !!(type && preview.issue)}
        >
          {type || !override ? "Apply override" : "Restore reported pay"}
        </button>
      </form>
      <p role="status">
        {message ||
          (!records.version
            ? "Refresh & review before changing pay."
            : type || override
              ? "Proposed gross · " + gross(preview)
              : "Changes apply to all shifts on this date only.")}
      </p>
    </>
  );
}
