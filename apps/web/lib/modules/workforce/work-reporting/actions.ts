"use server";

import { requirePagePermission } from "@/lib/profile";
import { readWorkCatalog } from "@/lib/shared/workforce/catalog-data";
import { allowedActivities, shiftFields } from "@/lib/shared/workforce/catalog";
import { actionFor, mutateRecord, formValues } from "@/lib/shared/workforce/mutations";
import { parseMeasurements } from "@/lib/framework/dynamic-forms/model";
import { monthBounds, type Shift } from "@/lib/shared/workforce/model";

export async function saveWorkEntry(month:string,id:string|null,form:FormData|null){
  monthBounds(month);
  const {supabase}=await requirePagePermission("work-reporting",actionFor(id,form));
  return mutateRecord(supabase,"workforce_shifts",id,form,async data=>{
    const {text,number,day}=formValues(data);
    const workDate=day(month), workerId=text("worker_id"), activityId=text("activity_id");
    const {data:employee}=await supabase.from("workforce_employees").select("type_id,active").eq("id",workerId).maybeSingle();
    if(!employee) throw new Error("Select an employee.");
    const {data:previous}=id?await supabase.from("workforce_shifts").select("worker_id,day,type_id,activity_id,field_snapshot,measurements").eq("id",id).maybeSingle():{data:null};
    const existing=previous as Pick<Shift,"worker_id"|"day"|"type_id"|"activity_id"|"field_snapshot"|"measurements">|null;
    const sameDay=existing&&existing.worker_id===workerId&&existing.day===workDate;
    const sameActivity=sameDay&&existing.activity_id===activityId;
    if (!sameActivity && existing?.field_snapshot.some(field => field.editable === false)) {
      throw new Error("This entry has locked fields. Keep the original employee, date and activity.");
    }
    const catalog=await readWorkCatalog(supabase);
    const rule=allowedActivities(catalog,sameDay?existing.type_id:employee.type_id).find(item=>item.activity_id===activityId);
    if(!sameActivity&&(!employee.active||!rule)) throw new Error("Select an activity allowed for this employee type.");
    const fields=shiftFields(catalog,rule,sameActivity ? existing.field_snapshot : undefined);
    if(text("field_signature")!==JSON.stringify(fields)) throw new Error("Reporting fields changed. Close and reopen the editor.");
    const measurements=parseMeasurements(data,fields,sameActivity ? existing.measurements : undefined, sameActivity ? existing.field_snapshot : undefined);
    const time=(key:string)=>{
      const value=text(key);
      if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error("Select both times.");
      return Number(value.slice(0,2))*60+Number(value.slice(3));
    };
    const start=time("start"),duration=(time("end")-start+1440)%1440,unpaid=number("unpaid",true)??0;
    if(duration<=unpaid||!Number.isInteger(unpaid)) throw new Error("The break must be shorter than the shift.");
    return {...(data.has("pay_type_id")?{pay_type_id:text("pay_type_id")||null}:{}),worker_id:workerId,activity_id:activityId,day:workDate,
      start_min:start,duration,unpaid,measurements,task:text("task")||"Work",
      note:text("note").slice(0,500),wage:number("wage",true)};
  });
}
