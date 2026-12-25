import "server-only";

import { requirePagePermission } from "@/lib/profile";
import { deleteTenantRow, type TenantTable } from "@/lib/tenant-data";
import { friendlyError } from "@/lib/errors";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";

export type WorkforceDb = Awaited<ReturnType<typeof requirePagePermission>>["supabase"];

/** Server-only persistence adapter. Each caller owns its permission and parser. */
export async function mutateRecord(
  db: WorkforceDb, table: TenantTable, id: string | null, form: FormData | null,
  parse: (form: FormData) => Record<string, unknown> | Promise<Record<string, unknown>>,
): Promise<ListMutationResult> {
  if (!form) {
    if (!id) return {ok:false,error:"Invalid record."};
    const {error}=await deleteTenantRow(db,table,id);
    return error?{ok:false,error}:{ok:true,notice:"Removed."};
  }
  let values: Record<string, unknown>;
  try {
    values=await parse(form);
  } catch(error) {
    return {ok:false,error:error instanceof Error?error.message:"Check the fields."};
  }
  const request=id?db.from(table).update(values).eq("id",id):db.from(table).insert(values);
  const {data,error}=await request.select("id").maybeSingle();
  if(error||!data) return {ok:false,error:error?.code==="23P01"?"This employee already has a shift during that time.":error?friendlyError(error):"Record is unavailable."};
  return {ok:true,notice:"Saved."};
}

export function actionFor(id:string|null,form:FormData|null) {
  return !form?"delete":id?"update":"create";
}

export function formValues(form:FormData){
  const text=(key:string)=>String(form.get(key)??"").trim();
  function number(key:string, optional:true):number|null;
  function number(key:string, optional?:false):number;
  function number(key:string, optional=false):number|null {
    if(optional&&!text(key)) return null;
    const value=Number(text(key));
    if(!text(key)||!Number.isFinite(value)||value<0||value>999999999)
      throw new Error("Enter a valid non-negative number for "+key+".");
    return value;
  }
  function day(month?:string) {
    const value=text("day");
    if(!/^(20\d\d|2100)-\d\d-\d\d$/.test(value) || (month&&!value.startsWith(month+"-")) ||
      Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value)
      throw new Error("Choose a valid work date.");
    return value;
  }
  return {text, number, day};
}
