import { groupDays, sum, type Records, type Employee } from "@/lib/shared/workforce/model";
import { crossesMidnight } from "@/lib/shared/workforce/work-time";

const cents = (value: number) => Math.round(Number(value) * 100);
export function latestOverride(records: Records, worker: string, day: string) {
  return records.overrides
    ?.filter((o) => o.worker_id === worker && o.day === day)
    .sort((a, b) => b.revision - a.revision)[0];
}

export function calculate(employee: Employee, records: Records) {
  const own = (row: { worker_id: string }) => row.worker_id === employee.id;
  const rates = [...records.rates].sort((a, b) => b.day.localeCompare(a.day));
  const adjustments = records.adjustments.filter(own);
  const days = groupDays(records.shifts.filter(own)).map(([day, rows]) => {
    const event = latestOverride(records, employee.id, day);
    const override = event?.pay_type_id ? event : undefined;
    const reported = rows[0].pay_type_id;
    const selected = override?.pay_type_id ?? reported;
    const group = rows[0].type_id;
    const candidates = rates.filter(
      (r) =>
        r.day <= day &&
        (r.worker_id === employee.id || r.type_id === group) &&
        (selected
          ? r.pay_type_id === selected
          : !records.payTypes || records.payTypes.some((t) => t.active && t.id === r.pay_type_id)),
    );
    const ambiguous = !selected && new Set(candidates.map((r) => r.pay_type_id)).size > 1;
    const conflict = rows.some((r) => r.type_id !== group || r.pay_type_id !== reported);
    const rate =
      ambiguous || conflict ? undefined : (candidates.find((r) => r.worker_id === employee.id) ?? candidates[0]);
    const minutes = sum(rows, (s) => s.duration - s.unpaid);
    const manual = (override ? [override] : rows).filter((s) => s.wage != null);
    const issue =
      !records.closed && rows.some(crossesMidnight)
        ? "Correct overnight entry in Work Reporting"
        : conflict
          ? "Conflicting shifts"
          : ambiguous
            ? "Choose a pay type"
            : !rate
              ? "Missing rate"
              : rate.basis === "Ledger"
                ? manual.length === 1
                  ? ""
                  : "Enter one ledger wage"
                : manual.length
                  ? "Remove ledger wage"
                  : "";
    const regular = rate ? Math.min(rate.regular, minutes) : 0;
    const overtime = rate ? minutes - regular : 0;
    const base =
      !rate || issue
        ? 0
        : rate.basis === "Ledger"
          ? cents(manual[0].wage!)
          : rate.basis === "Daily"
            ? cents(rate.base)
            : Math.round((cents(rate.base) * regular) / 60);
    const ot = !rate || issue ? 0 : Math.round((cents(rate.ot) * overtime) / 60);
    return {
      day,
      minutes,
      regular,
      overtime,
      base,
      ot,
      gross: base + ot,
      issue,
      group,
      reported,
      override,
      payType: rate?.pay_type_id ?? selected,
      effective: rate?.day,
      source: rate ? (rate.worker_id ? "Employee" : "Employee type") : undefined,
      basis: rate?.basis,
    };
  });
  const amount = (kind: string) =>
    sum(
      adjustments.filter((a) => a.kind === kind),
      (a) => cents(a.amount),
    );
  const allowance = amount("Allowance"),
    advance = amount("Advance"),
    deduction = amount("Deduction");
  const base = sum(days, (d) => d.base),
    ot = sum(days, (d) => d.ot);
  const issue = days.find((d) => d.issue)?.issue;
  return {
    ...employee,
    days,
    adjustments,
    allowance,
    advance,
    deduction,
    base,
    ot,
    issue,
    minutes: sum(days, (d) => d.minutes),
    regular: sum(days, (d) => d.regular),
    overtime: sum(days, (d) => d.overtime),
    net: issue ? null : base + ot + allowance - advance - deduction,
  };
}
