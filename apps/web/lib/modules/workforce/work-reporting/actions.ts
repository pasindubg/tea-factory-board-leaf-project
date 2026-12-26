"use server";

import { requirePagePermission } from "@/lib/profile";
import { readWorkCatalog } from "@/lib/shared/workforce/catalog-data";
import { allowedActivities, shiftFields } from "@/lib/shared/workforce/catalog";
import { actionFor, mutateRecord, formValues } from "@/lib/shared/workforce/mutations";
import { parseMeasurements } from "@/lib/framework/dynamic-forms/model";
import { workTime } from "@/lib/shared/workforce/work-time";
import { monthBounds, type Shift } from "@/lib/shared/workforce/model";

export async function saveWorkEntry(month:string,id:string|null,form:FormData|null){
  monthBounds(month);
  const {supabase}=await requirePagePermission("work-reporting",actionFor(id,form));
  return mutateRecord(supabase,"workforce_shifts",id,form,async data=>{
    const {text,number,day}=formValues(data);
    const workDate=day(month), workerId=text("worker_id"), activityId=text("activity_id");
    const time=workTime(text("start"),text("end"),number("unpaid",true)??0);
    if ("error" in time) throw new Error(time.error);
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
    return {...(data.has("pay_type_id")?{pay_type_id:text("pay_type_id")||null}:{}),worker_id:workerId,activity_id:activityId,day:workDate,
      ...time,measurements,task:text("task")||"Work",
      note:text("note").slice(0,500),wage:number("wage",true)};
  });
}
