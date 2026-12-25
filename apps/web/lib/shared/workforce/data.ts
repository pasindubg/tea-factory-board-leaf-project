import "server-only";
import type { requirePageAccess } from "@/lib/profile";
import {monthBounds,type Records,type Kind} from "./model";

export const tables={
  types:"workforce_types",employees:"workforce_employees",shifts:"workforce_shifts",rates:"payroll_rates",adjustments:"payroll_adjustments",
} as const;
const fields={
  types:"id,name,active",employees:"id,name,type_id,active,code,employment_type_id,department_id,designation_id,location_id,joined_on",
  shifts:"id,worker_id,type_id,day,activity_id,template_id,field_snapshot,measurements,task,start_min,duration,unpaid,wage,note",
  rates:"id,worker_id,type_id,day,basis,base,regular,ot",
  adjustments:"id,worker_id,day,kind,amount,note",
};
type Db=Awaited<ReturnType<typeof requirePageAccess>>["supabase"];
export async function readRows<K extends Kind>(db:Db,kind:K,month:string) {
  const {from,until}=monthBounds(month);
  const rows:unknown[]=[];
  for (;;) {
    let query=db.from(tables[kind]).select(fields[kind],{count:"exact"});
    if(kind==="shifts"||kind==="adjustments") query=query.gte("day",from).lt("day",until);
    if(kind!=="employees"&&kind!=="types") query=query.order("day",{ascending:false});
    else query=query.order("name");
    const {data,error,count}=await query.order("id").range(rows.length,rows.length+499);
    if(error || !data || count==null) throw new Error("Cannot read workforce data. Check the workforce migration and the Data API.");
    rows.push(...data);
    if(rows.length===count) return rows as Records[K];
    if(!data.length || rows.length>count) throw new Error("Records changed. Reload the month.");
  }
}
// The calling route owns page authorization and supplies its tenant-scoped client.
export async function readMonth(db: Db, month: string, mode: "workforce" | "payroll"): Promise<Records> {
  const [types, employees, shifts, rates, adjustments] = await Promise.all([
    readRows(db, "types", month),
    readRows(db, "employees", month),
    readRows(db, "shifts", month),
    mode === "payroll" ? readRows(db, "rates", month) : [],
    mode === "payroll" ? readRows(db, "adjustments", month) : [],
  ]);
  return { types, employees, shifts, rates, adjustments };
}
