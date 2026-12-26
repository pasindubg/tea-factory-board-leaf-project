import "server-only";
import type { requirePageAccess } from "@/lib/profile";
import {monthBounds,type PayOptions,type Records,type Kind} from "./model";

export const tables={
  payTypes:"workforce_pay_types",types:"workforce_types",employees:"workforce_employees",shifts:"workforce_shifts",rates:"payroll_rates",adjustments:"payroll_adjustments",
} as const;
const fields={
  payTypes:"id,name,basis,active",types:"id,name,active",employees:"id,pay_type_id,name,type_id,active,code,employment_type_id,department_id,designation_id,location_id,joined_on",
  shifts:"id,pay_type_id,worker_id,type_id,day,activity_id,template_id,field_snapshot,measurements,task,start_min,duration,unpaid,wage,note",
  rates:"id,pay_type_id,worker_id,type_id,day,basis,base,regular,ot",
  adjustments:"id,worker_id,day,kind,amount,note",
};
type Db=Awaited<ReturnType<typeof requirePageAccess>>["supabase"];
export async function readRows<K extends Kind>(db:Db,kind:K,month:string) {
  const {from,until}=monthBounds(month);
  const rows:unknown[]=[];
  for (;;) {
    let query=db.from(tables[kind]).select(fields[kind],{count:"exact"});
    if(kind==="shifts"||kind==="adjustments") query=query.gte("day",from).lt("day",until);
    if(kind!=="employees"&&kind!=="types"&&kind!=="payTypes") query=query.order("day",{ascending:false});
    else query=query.order("name");
    const {data,error,count}=await query.order("id").range(rows.length,rows.length+499);
    if(error || !data || count==null) throw new Error("Cannot read workforce data. Check the workforce migration and the Data API.");
    rows.push(...data);
    if(rows.length===count) return rows as NonNullable<Records[K]>;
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

export async function readPayroll(db:Db,month:string) {
  const {data,error}=await db.rpc("payroll_review",{period_start:monthBounds(month).from});
  if(error||!data?.version) throw new Error("Cannot load payroll review.");
  return data as Records;
}

// This projection exposes eligibility only, never rates or payroll amounts.
export async function readPayOptions(db:Db):Promise<PayOptions|null> {
  const {data,error}=await db.rpc("workforce_pay_options");
  if(error) throw new Error("Cannot load pay types.");
  return data;
}
