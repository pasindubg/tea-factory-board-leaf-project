"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import { formatDateTime } from "@/lib/dates";
import type { AutomationProcessRow } from "@/lib/list-resources";
import { updateProcess } from "./actions";

type Sensor = {sensor:string; unit:string; quality:string; temperature?:number|null; wet?:number|null; dry?:number|null};
function reading(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value.toFixed(1) + " °F" : "—";
}

function Latest({row}: {row: AutomationProcessRow}) {
  if (!row.sourceAt || !row.latest) return <span>Waiting for data</span>;
  if (row.program !== "gltea-kumudu") return <span>Result received</span>;
  const data = row.latest as {stove?:Sensor; troughs?:Sensor[]};
  if (!data.stove || !Array.isArray(data.troughs) || data.troughs.length !== 6 ||
      [data.stove,...data.troughs].some(s=>!s || s.unit !== "F")) return <span>Unavailable</span>;
  const stale = Date.now() - Date.parse(row.sourceAt) > (row.interval + 5) * 60_000;
  return <details className="space-y-2">
    <summary className="cursor-pointer font-medium">
      {stale ? "Stale · " : ""}Dryer 2 {reading(data.stove.temperature)}
    </summary>
    {data.troughs.map(s=><p key={s.sensor} className="text-xs">
      {s.sensor} · Wet {reading(s.wet)} · Dry {reading(s.dry)}{s.quality !== "ok" ? " · "+s.quality : ""}
    </p>)}
  </details>;
}

const columns: EntityListColumn<AutomationProcessRow>[] = [
  {key:"label",label:"Process",accessor:r=>r.label,sortable:true},
  {key:"enabled",label:"Schedule",accessor:r=>r.enabled,sortable:true,
    render:r=>r.enabled ? (r.failed ? "Last check failed" : "Enabled") : "Paused",
    input:({row})=>({name:"state",value:row?.enabled ? "enabled" : "paused",
      options:[{value:"enabled",label:"Enabled"},{value:"paused",label:"Paused"}]})},
  {key:"interval",label:"Minutes",accessor:r=>r.interval,sortable:true,searchInput:"number",
    input:({row})=>({name:"interval",value:row?.interval ?? 5,
      options:Array.from({length:12},(_,i)=>({value:String((i+1)*5),label:String((i+1)*5)}))})},
  {key:"sourceAt",label:"Source time",accessor:r=>r.sourceAt ?? "",sortable:true,searchInput:"date",
    render:r=>formatDateTime(r.sourceAt)},
  {key:"latest",label:"Latest readings",render:r=><Latest row={r}/>, minWidth:300},
];

export function ProcessList({rows}: {rows:AutomationProcessRow[]}) {
  return <EntityList resource={{key:"automations.processes"}} initialRows={rows}
    definition={{columns,selectionMode:"single",edit:true}} getId={row=>row.id} rowLabel={row=>row.label}
    edit={{label:"Edit schedule",canEdit:true,action:(row,form)=>updateProcess(row.id,row.revision,form)}}
    emptyMessage="Your platform administrator has not assigned an automation process yet." />;
}
