"use client";
import Link from "next/link";
import { useCallback, useState } from "react";
import { EntityListTabs } from "@/components/entity-list";
import { Report, decimal } from "@/lib/shared/workforce/lists";
import { sum, type Records, type Adjustment } from "@/lib/shared/workforce/model";
import { Adjustments } from "./lists";
import { DayReview, MonthReview } from "./review";
import { payLabel } from "@/lib/shared/workforce/pay-options";
import { calculate } from "./calculate";

const money = (cents: number | null) =>
  cents == null
    ? "—"
    : (cents / 100).toLocaleString("en-LK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hour = (minutes: number) => decimal(minutes / 60);
const columns = {
  name: "Employee",
  type: "Current employee type",
  status: "Status",
  net: "Net LKR",
  days: "Days",
  hours: "Hours",
  regular: "Regular h",
  overtime: "OT h",
  base: "Base LKR",
  ot: "OT LKR",
  allowance: "Allowances",
  advance: "Advances",
  deduction: "Deductions",
};

export function Payroll({ initial, month }: { initial: Records; month: string }) {
  const [records, update] = useState(initial);
  const [selected, select] = useState("");
  const [category, filter] = useState("");
  const changeAdjustments = useCallback(
    (adjustments: Adjustment[]) =>
      update((previous) => {
        const same =
          previous.adjustments.length === adjustments.length &&
          adjustments.every((row) =>
            previous.adjustments.some(
              (a) =>
                a.id === row.id &&
                a.worker_id === row.worker_id &&
                a.day === row.day &&
                a.kind === row.kind &&
                Number(a.amount) === Number(row.amount) &&
                a.note === row.note,
            ),
          );
        return same || previous.closed ? previous : { ...previous, adjustments, version: undefined };
      }),
    [],
  );
  const all = records.employees
    .map((e) => calculate(e, records))
    .filter((e) => e.days.length || e.adjustments.length);
  const visible = all.filter((e) => !category || e.type_id === category);
  const person = visible.find((e) => e.id === selected) ?? visible[0];
  function summary(group: typeof all) {
    const blocked = group.some((e) => e.issue);
    return {
      days: sum(group, (e) => e.days.length),
      hours: hour(sum(group, (e) => e.minutes)),
      regular: hour(sum(group, (e) => e.regular)),
      overtime: hour(sum(group, (e) => e.overtime)),
      base: blocked ? null : sum(group, (e) => e.base) / 100,
      ot: blocked ? null : sum(group, (e) => e.ot) / 100,
      allowance: sum(group, (e) => e.allowance) / 100,
      advance: sum(group, (e) => e.advance) / 100,
      deduction: sum(group, (e) => e.deduction) / 100,
      net: blocked ? null : sum(group, (e) => e.net!) / 100,
    };
  }
  const total = summary(all);
  const monthly = visible.map((e) => ({
    id: e.id,
    name: e.name,
    type: records.types.find((t) => t.id === e.type_id)?.name,
    status: e.issue ?? "Ready",
    ...summary([e]),
  }));
  const categories = records.types.map((t) => {
    const group = all.filter((e) => e.type_id === t.id);
    return { id: t.id, name: t.name, staff: group.length, ...summary(group) };
  });
  const label = (id?: string | null) => payLabel(records.payTypes ?? [], id);
  const employeeName = (worker: string) => records.employees.find((e) => e.id === worker)?.name;
  const history = (records.overrides ?? [])
    .filter((o) => !category || visible.some((e) => e.id === o.worker_id))
    .map((o) => ({
      id: o.id,
      day: o.day,
      name: employeeName(o.worker_id),
      revision: o.revision,
      method: label(o.pay_type_id) ?? "Restored",
      wage: o.wage,
      reason: o.reason,
      actor: o.actor_id,
      time: o.recorded_at,
    }));
  const daily = visible.flatMap((e) =>
    e.days.map((d) => ({
      id: e.id + d.day,
      name: e.name,
      day: d.day,
      reported: label(d.reported) ?? "Automatic",
      applied: label(d.payType),
      decision: d.override ? "Override" : d.reported ? "Reported" : "Automatic",
      source: d.source,
      effective: d.effective,
      basis: d.basis,
      hours: hour(d.minutes),
      regular: hour(d.regular),
      overtime: hour(d.overtime),
      base: d.issue ? null : d.base / 100,
      ot: d.issue ? null : d.ot / 100,
      gross: d.issue ? null : d.gross / 100,
      status: d.issue || "Ready",
    })),
  );
  const selectClass = "rounded-lg border bg-[var(--md-surface)] p-2";
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-5 rounded-xl bg-[var(--md-surface-container)] p-4 font-semibold print:hidden">
        <span>All types · {all.length} employees</span>
        <span>{total.hours} hours</span>
        <span>{total.overtime} OT hours</span>
        <span>
          {total.net === null
            ? "Review daily pay before using totals"
            : "Net LKR " + money(Math.round(total.net * 100))}
        </span>
        <label className="flex items-center gap-2">
          Current employee type
          <select className={selectClass} value={category} onChange={(e) => filter(e.target.value)}>
            <option value="">All employee types</option>
            {records.types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <MonthReview
        {...{ month, records, update }}
        filtered={!!category}
        count={all.length}
        net={total.net === null ? null : money(Math.round(total.net * 100))}
      />
      <Link className="block underline print:hidden" href="/dashboard/basic-data/pay-rules">
        Manage pay rules
      </Link>
      <EntityListTabs
        tabs={[
          {
            id: "monthly",
            label: "Monthly payroll",
            content: <Report scope="monthly" rows={monthly} columns={columns} />,
          },
          {
            id: "adjust",
            label: "Adjustments",
            content: records.closed ? (
              <Report
                scope="adjustments"
                rows={records.adjustments.map((a) => ({ ...a, name: employeeName(a.worker_id) }))}
                columns={{ day: "Date", name: "Employee", kind: "Type", amount: "Amount (LKR)", note: "Remarks" }}
              />
            ) : (
              <Adjustments {...{ records, month }} onRowsChange={changeAdjustments} />
            ),
          },
          {
            id: "daily",
            label: "Daily pay",
            content: (
              <Report
                scope="daily"
                rows={daily}
                columns={{
                  day: "Date",
                  name: "Employee",
                  status: "Check",
                  reported: "Reported",
                  applied: "Pay type",
                  decision: "Selection",
                  source: "Rate source",
                  effective: "Effective from",
                  basis: "Basis",
                  hours: "Hours",
                  regular: "Regular h",
                  overtime: "OT h",
                  base: "Base",
                  ot: "OT",
                  gross: "Gross LKR",
                }}
              />
            ),
          },
          {
            id: "types",
            label: "By current type",
            content: (
              <Report
                scope="categories"
                rows={categories}
                columns={{
                  name: "Current employee type",
                  staff: "Staff",
                  days: "Days",
                  hours: "Hours",
                  overtime: "OT h",
                  base: "Base",
                  ot: "OT",
                  allowance: "Allowances",
                  advance: "Advances",
                  deduction: "Deductions",
                  net: "Net LKR",
                }}
              />
            ),
          },
          {
            id: "history",
            label: "Override history",
            content: (
              <Report
                scope="override-history"
                rows={history}
                columns={{
                  day: "Work date",
                  name: "Employee",
                  revision: "Revision",
                  method: "Change",
                  wage: "Day wage",
                  reason: "Reason",
                  actor: "Changed by (ID)",
                  time: "Recorded at (UTC)",
                }}
              />
            ),
          },
          {
            id: "statement",
            label: "Employee statement",
            content: person ? (
              <div className="space-y-4">
                <div className="flex flex-wrap gap-3 print:hidden">
                  <select
                    aria-label="Employee statement"
                    className={selectClass}
                    value={person.id}
                    onChange={(e) => select(e.target.value)}
                  >
                    {visible.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                  </select>
                  <button
                    className="rounded-lg border px-4 disabled:opacity-50"
                    disabled={!!person.issue}
                    onClick={() => window.print()}
                  >
                    Print statement
                  </button>
                </div>
                <DayReview key={person.id} {...{ person, month, records, update }} />
                {person.issue ? (
                  <p role="alert">{person.issue} · Check Daily pay.</p>
                ) : (
                  <article id="pay-statement" className="max-w-3xl space-y-4 rounded-xl border p-5">
                    <h2 className="text-xl font-semibold">
                      {person.name} · {month} · {records.closed ? "Finalized" : "Draft"}
                    </h2>
                    <p>
                      {person.days.length} days · {hour(person.regular)} regular hours · {hour(person.overtime)}{" "}
                      overtime hours
                    </p>
                    <div className="overflow-auto">
                      <table className="w-full text-right text-sm tabular-nums">
                        <thead>
                          <tr>
                            <th>Date</th>
                            <th>Pay type</th>
                            <th>Regular h</th>
                            <th>OT h</th>
                            <th>Base</th>
                            <th>OT</th>
                            <th>Gross LKR</th>
                          </tr>
                        </thead>
                        <tbody>
                          {person.days.map((d) => (
                            <tr key={d.day}>
                              <td>{d.day}</td>
                              <td>{label(d.payType) ?? d.basis}</td>
                              <td>{hour(d.regular)}</td>
                              <td>{hour(d.overtime)}</td>
                              <td>{money(d.base)}</td>
                              <td>{money(d.ot)}</td>
                              <td>{money(d.gross)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p>
                      Base {money(person.base)} · Overtime {money(person.ot)} · Gross{" "}
                      {money(person.base + person.ot)}
                    </p>
                    {person.adjustments.map((a) => (
                      <p className="flex justify-between" key={a.id}>
                        <span>
                          {a.day} · {a.kind} {a.note}
                        </span>
                        <span>
                          {a.kind === "Allowance" ? "+" : "−"}
                          {money(Math.round(a.amount * 100))}
                        </span>
                      </p>
                    ))}
                    <strong>Net pay LKR {money(person.net)}</strong>
                    <style>
                      {
                        "@media print {body:has(#pay-statement) *:not(:has(#pay-statement), #pay-statement, #pay-statement *) {display:none!important} body:has(#pay-statement) * {overflow:visible!important;height:auto!important;max-height:none!important;color:black!important;background:white!important}}"
                      }
                    </style>
                  </article>
                )}
              </div>
            ) : (
              <p>No payroll activity for this selection.</p>
            ),
          },
        ]}
      />
    </div>
  );
}
