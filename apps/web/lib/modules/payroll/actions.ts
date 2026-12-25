"use server";

import { requirePagePermission } from "@/lib/profile";
import { actionFor, mutateRecord, formValues } from "@/lib/shared/workforce/mutations";
import { monthBounds } from "@/lib/shared/workforce/model";

export async function savePayRule(id:string|null,form:FormData|null){
  const {supabase}=await requirePagePermission("pay-rules",actionFor(id,form));
  return mutateRecord(supabase,"payroll_rates",id,form,data=>{
    const {text,number,day}=formValues(data);
    const basis=text("basis");
    return {day:day(),type_id:text("type_id")||null,worker_id:text("worker_id")||null,
      basis, regular:Math.round(number("regular")*60),base:basis==="Ledger"?0:number("base"),ot:number("ot")};
  });
}

export async function saveAdjustment(month:string,id:string|null,form:FormData|null){
  monthBounds(month);
  const {supabase}=await requirePagePermission("payroll",actionFor(id,form));
  return mutateRecord(supabase,"payroll_adjustments",id,form,data=>{
    const {text,number,day}=formValues(data);
    return {day:day(month),worker_id:text("worker_id"),kind:text("kind"),amount:number("amount"),note:text("note").slice(0,500)};
  });
}
