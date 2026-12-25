"use client";

import { useState } from "react";
import Link from "next/link";
import { Report, decimal } from "@/lib/shared/workforce/lists";
import { inputClass } from "@/lib/framework/dynamic-forms/fields";
import { groupDays, hours, sum, type Records } from "@/lib/shared/workforce/model";
import type { Catalog } from "@/lib/shared/workforce/catalog";
import { calculateIndicator } from "./calculate";

export function Performance({ records, catalog }: { records: Records; catalog: Catalog }) {
  const [templateId, setTemplate] = useState("");
  const [typeId, setType] = useState("");
  const [activityId, setActivity] = useState("");
  const [department, setDepartment] = useState("");
  const [location, setLocation] = useState("");
  const indicators = catalog.indicators.filter(indicator => indicator.active && indicator.template_id === templateId);
  const entries = records.shifts.filter(row => (!typeId || row.type_id === typeId) && (!activityId || row.activity_id === activityId));
  const comparisons = records.employees.filter(employee => (!department || employee.department_id===department) && (!location || employee.location_id===location))
    .flatMap(employee => {
      const work = entries.filter(entry => entry.worker_id === employee.id);
      if (!work.length) return [];
      const values = Object.fromEntries(indicators.map(indicator=>[indicator.id, calculateIndicator(indicator,work)]));
      return [{ id:employee.id, name:employee.name, days:groupDays(work).length, hours:decimal(sum(work,hours)), values }];
    });
  const columns: Record<string,string> = {name:"Employee",days:"Days",hours:"Hours"};
  for (const indicator of indicators) {
    columns[indicator.id] = indicator.name+(indicator.unit ? " ("+indicator.unit+")" : "");
    if (indicator.direction!=="None") columns["rank_"+indicator.id] = indicator.name+" rank";
  }
  const rows = comparisons.map(({values,...row})=>{
    const result: {id:string}&Record<string,string|number|null> = {...row};
    for (const indicator of indicators) {
      const value=values[indicator.id];
      result[indicator.id]=value===null?null:decimal(value);
      // Require an equivalent activity scope (per-indicator or explicit
      // selected activity) and type before showing comparative ranks.
      if (indicator.direction!=="None") {
        result["rank_"+indicator.id] = value===null || (!indicator.activity_id && !activityId) || !typeId ? null :
          1+comparisons.filter(other=>{
            const candidate=other.values[indicator.id];
            return candidate!==null && (indicator.direction==="Higher"?candidate>value:candidate<value);
          }).length;
      }
    }
    return result;
  });
  const filter = (label:string, value:string, onChange:(id:string)=>void, options:{id:string;name:string}[], empty:string) =>
    <label>{label}<select className={inputClass} value={value} onChange={event=>onChange(event.target.value)}>
      <option value="">{empty}</option>{options.map(option=><option key={option.id} value={option.id}>{option.name}</option>)}</select></label>;
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 rounded-xl bg-[var(--md-surface-container)] p-4">
      {filter("Performance template",templateId,setTemplate,catalog["performance-templates"].filter(template=>template.active),"Attendance summary")}
      {filter("Employee type",typeId,setType,records.types,"All")}
      {filter("Activity",activityId,setActivity,catalog.activities,"All")}
      {filter("Department (current)",department,setDepartment,catalog.departments,"All")}
      {filter("Work location (current)",location,setLocation,catalog.locations,"All")}
    </div>
    {templateId && !indicators.length && <p>This template has no active indicators. <Link className="underline" href="/dashboard/basic-data/indicators">Configure indicators</Link>.</p>}
    {indicators.some(indicator=>indicator.direction!=="None") && <p className="text-sm">Select an employee type and a comparable activity to display rankings. Blank values indicate unavailable measurements.</p>}
    <Report scope="performance" columns={columns} rows={rows}/>
  </div>;
}
