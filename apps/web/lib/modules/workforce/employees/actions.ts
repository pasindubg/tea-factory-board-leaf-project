"use server";

import { requirePagePermission } from "@/lib/profile";
import { actionFor, mutateRecord, formValues } from "@/lib/shared/workforce/mutations";

export async function saveEmployeeType(id:string|null,form:FormData|null){
  const {supabase}=await requirePagePermission("employee-types",actionFor(id,form));
  return mutateRecord(supabase,"workforce_types",id,form,data=>{
    const {text}=formValues(data);
    const name=text("name");
    if(!name||name.length>100) throw new Error("Enter an employee type name.");
    return {name,active:data.has("active")};
  });
}

export async function saveEmployee(id:string|null,form:FormData|null){
  const {supabase}=await requirePagePermission("employees",actionFor(id,form));
  return mutateRecord(supabase,"workforce_employees",id,form,data=>{
    const {text}=formValues(data);
    const name=text("name");
    if(!name||name.length>100) throw new Error("Enter an employee name.");
    if(text("code").length>50) throw new Error("Employee number must be at most 50 characters.");
    return {
      ...(data.has("pay_type_id")?{pay_type_id:text("pay_type_id")||null}:{}),
      name,type_id:text("type_id"),active:data.has("active"),
      code:text("code")||null,employment_type_id:text("employment_type_id")||null,
      department_id:text("department_id")||null,designation_id:text("designation_id")||null,
      location_id:text("location_id")||null,joined_on:text("joined_on")||null,
    };
  });
}

export async function savePayType(id:string|null,form:FormData|null){
  const {supabase}=await requirePagePermission("pay-types",actionFor(id,form));
  return mutateRecord(supabase,"workforce_pay_types",id,form,data=>{
    const {text}=formValues(data);
    const name=text("name"),basis=text("basis");
    if(!name||name.length>80) throw new Error("Enter a pay type name up to 80 characters.");
    if(!["Daily","Hourly","Ledger"].includes(basis)) throw new Error("Select a calculation method.");
    return {name,basis,active:data.has("active")};
  });
}
