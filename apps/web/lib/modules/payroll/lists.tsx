"use client";

import { payChoices, payLabel } from "@/lib/shared/workforce/pay-options";
import { choice, reference, WorkforceList } from "@/lib/shared/workforce/lists";
import { monthBounds, type Adjustment, type Rate, type Records } from "@/lib/shared/workforce/model";
import { savePayRule, saveAdjustment } from "./actions";

const money = { type: "number", required: true, step: 0.01, min: 0, max: 999999999 } as const;

export function PayRules({ records, month }: { records: Records; month: string }) {
  const types = records.payTypes ?? [];
  const appliesTo = (row: Rate) => row.worker_id ? "Employee" : "Employee type";
  const target = (row: Rate) => row.worker_id
    ? records.employees.find(employee => employee.id === row.worker_id)?.name
    : records.types.find(type => type.id === row.type_id)?.name;

  return (
    <WorkforceList kind="rates" rows={records.rates} month={month} label={row => target(row) ?? appliesTo(row)}
      columns={[
        { key: "day", label: "Effective from", accessor: row => row.day, minWidth: 195, searchInput: "date",
          input: ({ row }) => ({ type: "date", required: true, min: "2000-01-01", max: "2100-12-31",
            value: row?.day ?? monthBounds(month).from }) },
        choice("scope", "Applies to", ["Employee type", "Employee"], appliesTo, "Employee type"),
        { key: "target", label: "Type or employee", accessor: target, minWidth: 225,
          input: ({ row, changes }) => {
            const personal = (changes.scope ?? (row && appliesTo(row))) === "Employee";
            return {
              name: personal ? "worker_id" : "type_id", required: true,
              source: personal ? "workforce.employees" : "workforce.types",
              value: (personal ? row?.worker_id : row?.type_id) ?? "",
              label: personal ? "Employee" : "Employee type",
            };
          } },
        { key:"pay_type_id", label:"Pay type", minWidth:200,
          accessor: row => payLabel(types,row.pay_type_id) ?? row.basis,
          input: ({row}) => ({required:true,track:true,value:row?.pay_type_id??"",
            choices:[{value:"",label:"Choose pay type"},...payChoices(types.filter(t=>t.active||t.id===row?.pay_type_id))]}) },
        { key:"basis", label:"Calculation", accessor:row=>row.basis,
          input:({row,changes})=>({output:types.find(t=>t.id===(changes.pay_type_id??row?.pay_type_id))?.basis??"—"}) },
        { key: "base", label: "Base LKR", accessor: row => row.base, searchInput: "number",
          input: ({ row, changes }) => {
            const basis = types.find(t=>t.id===(changes.pay_type_id??row?.pay_type_id))?.basis;
            return basis === "Ledger" ? null : { ...money, min: 0.01, placeholder: basis === "Daily" ? "Per day" : "Per hour" };
          } },
        { key: "regular", label: "Regular hours / day", minWidth: 210, accessor: row => row.regular / 60, searchInput: "number",
          input: ({ row }) => ({ type: "number", step: "any", required: true, min: 1 / 60, max: 24,
            value: row ? row.regular / 60 : 8 }) },
        { key: "ot", label: "OT LKR/h", accessor: row => row.ot, searchInput: "number", input: money },
      ]}
      save={savePayRule}
    />
  );
}

export function Adjustments({ records, month, onRowsChange }: {
  records: Records; month: string; onRowsChange: (rows: Adjustment[]) => void;
}) {
  const { from, until } = monthBounds(month);
  const last = new Date(Date.parse(until) - 86400000).toISOString().slice(0, 10);
  const employee = reference<Adjustment>("employee", "Employee", "workforce.employees", records.employees,
    row => row.worker_id, { name: "worker_id", required: true });
  return (
    <WorkforceList kind="adjustments" rows={records.adjustments} month={month} onRowsChange={onRowsChange}
      label={row => String(employee.accessor?.(row) || "Employee")}
      columns={[
        { key: "day", label: "Date", accessor: row => row.day, minWidth: 180, searchInput: "date",
          input: ({ row }) => ({ type: "date", min: from, max: last, value: row?.day ?? from, required: true }) },
        employee,
        choice<Adjustment>("kind", "Type", ["Allowance", "Advance", "Deduction"], row => row.kind, "Allowance"),
        { key: "amount", label: "Amount (LKR)", accessor: row => row.amount, searchInput: "number",
          input: { ...money, min: 0.01 } },
        { key: "note", label: "Remarks", accessor: row => row.note, minWidth: 240, input: { maxLength: 500 } },
      ]}
      save={(id, data) => saveAdjustment(month, id, data)}
    />
  );
}
