"use client";

import type { EntityListColumn } from "@/components/entity-list";
import type { Draft } from "@/components/inline-field";
import { applyCalculations, type Measurements } from "@/lib/framework/dynamic-forms/model";
import { measurementInput } from "@/lib/framework/dynamic-forms/fields";
import { allowedActivities, shiftFields, type Catalog } from "@/lib/shared/workforce/catalog";
import { reference, decimal } from "@/lib/shared/workforce/lists";
import { eligiblePayTypes, payChoices, payLabel } from "@/lib/shared/workforce/pay-options";
import { crossesMidnight, END_OF_DAY, MINUTES_PER_DAY, workTime } from "@/lib/shared/workforce/work-time";
import { type PayOptions, clock, hours, monthBounds, type Employee, type Shift } from "@/lib/shared/workforce/model";

function endTime(row: Shift) {
  const finish = row.start_min + row.duration;
  return finish === MINUTES_PER_DAY ? END_OF_DAY : clock(finish);
}

function draftTime({ row, changes }: Draft<Shift>) {
  const start = changes.start ?? (row ? clock(row.start_min) : "");
  const end = changes.end ?? (row ? endTime(row) : "");
  if (!start || !end) return null;
  return workTime(start, end, Number(changes.unpaid ?? row?.unpaid ?? 0));
}

export function workColumns(catalog: Catalog, employees: Employee[], shifts: Shift[], month: string, payOptions?: PayOptions | null): EntityListColumn<Shift>[] {
  const { from, until } = monthBounds(month);
  const last = new Date(Date.parse(until) - 86400000).toISOString().slice(0, 10);
  const fields = new Map(catalog.fields.map(field => {
    const unit = field.kind === "Percentage" ? "%" : catalog.units.find(unit => unit.id === field.unit_id)?.name;
    return [field.id, unit ? `${field.name} (${unit})` : field.name];
  }));
  for (const shift of shifts) for (const field of shift.field_snapshot) {
    if (!fields.has(field.id)) fields.set(field.id, field.unit ? `${field.name} (${field.unit})` : field.name);
  }

  function resolve({ row, changes }: Draft<Shift>) {
    const workerId = changes.worker_id ?? row?.worker_id;
    const day = changes.day ?? row?.day ?? from;
    const activity = changes.activity_id ?? row?.activity_id;
    const employee = employees.find(item => item.id === workerId);
    const sameDay = row && row.worker_id === workerId && row.day === day;
    const historical = sameDay && row.activity_id === activity;
    const rules = allowedActivities(catalog, sameDay ? row.type_id : employee?.type_id);
    const rule = rules.find(item => item.activity_id === activity);
    const snapshot = shiftFields(catalog, rule, historical ? row.field_snapshot : undefined);
    const options = catalog.activities.filter(item =>
      (sameDay && row.activity_id === item.id) ||
      (employee?.active !== false && rules.some(value => value.activity_id === item.id))
    ).map(item => ({ value: item.id, label: item.name }));
    const values: Measurements = {};
    const calculated = snapshot.some(field => field.formula);
    if (calculated) for (const field of snapshot) {
      if (field.formula) continue;
      const raw = changes[field.id] ?? (historical ? row.measurements[field.id] : undefined);
      if (raw !== "" && raw != null) values[field.id] = Number(raw);
    }
    const errors = applyCalculations(snapshot, values, true);
    return { options, snapshot, historical, activity, day, workerId, values, errors, calculated };
  }
  // All cells in one draft share the same snapshot until a dependency changes.
  const cache = new WeakMap<Draft<Shift>["changes"], ReturnType<typeof resolve>>();
  function settings(draft: Draft<Shift>) {
    const current = cache.get(draft.changes) ?? resolve(draft);
    cache.set(draft.changes, current);
    return current;
  }

  const measurements: EntityListColumn<Shift>[] = Array.from(fields, ([id, label]) => ({
    key: id, label, minWidth: 190, accessor: row => row.measurements[id],
    draftPosition: draft => {
      const position = settings(draft).snapshot.findIndex(field => field.id === id);
      return position < 0 ? null : position;
    },
    input: draft => {
      const { snapshot, historical, workerId, day, activity, values, errors, calculated } = settings(draft);
      const definition = snapshot.find(field => field.id === id);
      if (!definition) return null;
      if (definition.formula) return { output: errors[id] ?? String(values[id] ?? "—") };
      return {
        ...measurementInput(definition, historical ? draft.row?.measurements[id] : undefined),
        track: calculated,
        locked: Boolean(historical && draft.row?.field_snapshot.some(f => f.id === id && f.editable === false)),
        resetKey: `${workerId}-${day}-${activity}`,
      };
    },
  }));

  const locked = (row?: Shift) => row?.field_snapshot.some(field => field.editable === false);
  return [
    { key: "day", label: "Work date", accessor: row => row.day, minWidth: 185, searchInput: "date",
      input: ({ row }) => ({ type: "date", locked: locked(row), required: true, min: from, max: last, value: row?.day ?? from, clear: ["activity_id", ...fields.keys()] }) },
    reference<Shift>("worker_id", "Employee", "workforce.employees", employees, row => row.worker_id,
      ({ row }) => ({ locked: locked(row), required: true, clear: ["activity_id", ...fields.keys()] })),
    reference<Shift>("activity_id", "Activity", "workforce.activities", catalog.activities, row => row.activity_id,
      draft => {
        const { snapshot, options, workerId, day, activity } = settings(draft);
        return {
          locked: locked(draft.row), required: true, track: true, clear: [...fields.keys()], value: activity ?? "", options, resetKey: `${workerId}-${day}`,
          placeholder: !workerId ? "Select employee first" : options.length ? "Select activity" : "No assigned activities",
          hint: activity ? (snapshot.length ? snapshot.map(field => field.name).join(" · ") : "No reporting fields assigned.") : undefined,
          extra: formId => <input type="hidden" form={formId} name="field_signature" value={JSON.stringify(snapshot)} />,
        };
      }),
    ...measurements,
    { key: "pay_type_id", draftPosition: () => payOptions ? Number.MAX_SAFE_INTEGER : null, label: "Pay type", minWidth: 210,
      accessor: row => payLabel(payOptions?.payTypes ?? [],row.pay_type_id) ?? "Automatic",
      input: draft => {
        if (!payOptions) return null;
        const {workerId,day} = settings(draft);
        const {row}=draft;
        const employee=employees.find(item=>item.id===workerId);
        const same=row && row.worker_id===workerId && row.day===day;
        const sibling=(draft.rows ?? shifts).find(s=>s.worker_id===workerId && s.day===day && s.id!==row?.id);
        const options=eligiblePayTypes(payOptions.payTypes,payOptions.assignments,workerId,
          same ? row.type_id : employee?.type_id,day);
        const original=same ? row.pay_type_id : employee?.pay_type_id;
        const resetKey=workerId+"-"+day;
        if (sibling || (same && original && !payLabel(options, original))) {
          const fixed=sibling ? sibling.pay_type_id : original;
          return {output:payLabel(payOptions.payTypes,fixed) ?? "Automatic",resetKey,
            hint:"Review this day in Payroll",extra:formId=><input type="hidden" form={formId} name="pay_type_id" value={fixed??""}/>};
        }
        const value=payLabel(options,original) ? original! : options.length===1 ? options[0].id : "";
        return {resetKey,value,required:options.length>0,choices:[
          {value:"",label: !workerId?"Select employee first":options.length?"Choose pay type":"No applicable rule"}, ...payChoices(options)],
          hint: workerId && !options.length ? "Add a rule before payroll" : undefined};
      } },
    { key: "task", label: "Task / reference", accessor: row => row.task, minWidth: 210, input: { maxLength: 100 } },
    { key: "start", label: "Time in", accessor: row => clock(row.start_min), minWidth: 165,
      input: { type: "time", required: true, track: true } },
    { key: "end", label: "Time out", minWidth: 205,
      accessor: row => crossesMidnight(row) ? endTime(row) + " (next date)" : endTime(row),
      input: draft => {
        const time = draftTime(draft);
        return { type: "time", required: true, track: true, allowDayEnd: true,
          value: draft.row ? endTime(draft.row) : "",
          hint: time && "error" in time ? time.error : undefined };
      } },
    { key: "unpaid", label: "Break (min)", accessor: row => row.unpaid, searchInput: "number",
      input: ({ row }) => ({ type: "number", min: 0, max: 1439, step: 1, track: true, value: row?.unpaid ?? 0 }) },
    { key: "hours", label: "Hours", accessor: row => decimal(hours(row)), minWidth: 110, searchInput: "number",
      input: draft => {
        const time = draftTime(draft);
        return { output: !time || "error" in time ? "—" : String(decimal((time.duration - time.unpaid) / 60)) };
      } },
    { key: "wage", label: "Manual pay (LKR)", accessor: row => row.wage, minWidth: 190, searchInput: "number",
      input: { type: "number", min: 0, max: 999999999, step: 0.01 } },
    { key: "note", label: "Remarks", accessor: row => row.note, minWidth: 240, input: { maxLength: 500 } },
  ];
}
