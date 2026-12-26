import type { FieldDefinition, Measurements } from "@/lib/framework/dynamic-forms/model";

export type EmployeeType = { id: string; name: string; active?: boolean };
export type Employee = { pay_type_id?:string|null; id: string; name: string; type_id: string; active?: boolean;
  code?: string | null; employment_type_id?: string | null; department_id?: string | null;
  designation_id?: string | null; location_id?: string | null; joined_on?: string | null };
type Entry = { id: string; worker_id: string; day: string };
export type Shift = Entry & { pay_type_id?:string|null;
  type_id: string; activity_id: string; task: string; start_min: number; duration: number; unpaid: number;
  template_id: string | null; field_snapshot: FieldDefinition[]; measurements: Measurements;
  wage: number | null; note: string | null;
};
export type Rate = {pay_type_id?:string|null;id:string;day:string;worker_id:string|null;type_id:string|null;basis:"Daily"|"Hourly"|"Ledger"; regular:number; base:number; ot:number};
export type Adjustment = Entry & {kind:"Allowance"|"Advance"|"Deduction"; amount:number; note:string|null};
export type PayType = {id:string;name:string;basis:Rate["basis"];active:boolean};
export type Assignment = Pick<Rate,"pay_type_id"|"worker_id"|"type_id"|"day">;
export type PayOptions = {payTypes:PayType[];assignments:Assignment[];today:string};
export type PayOverride = Entry & {revision:number;pay_type_id:string|null;wage:number|null;reason:string;actor_id:string;recorded_at:string};
export type Records = {payTypes?:PayType[];overrides?:PayOverride[];version?:string;closed?:string;closedBy?:string;types:EmployeeType[]; employees:Employee[]; shifts:Shift[]; rates:Rate[]; adjustments:Adjustment[]};
export type Kind = "types"|"employees"|"shifts"|"rates"|"adjustments"|"payTypes";

export function monthBounds(month:string) {
  if (!/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month");
  const [year,m]=month.split("-").map(Number);
  return {from:month+"-01",until:new Date(Date.UTC(year,m,1)).toISOString().slice(0,10)};
}
export function clock(minutes:number) {
  return [Math.floor(minutes/60)%24,minutes%60].map(n=>String(n).padStart(2,"0")).join(":");
}
export const hours=(s:Shift)=>(s.duration-s.unpaid)/60;
export const sum=<T,>(items:T[],fn:(item:T)=>number)=>items.reduce((total,row)=>total+fn(row),0);
export function groupDays(shifts:Shift[]) {
  const dates=new Map<string,Shift[]>();
  for(const shift of shifts) {
    if (!dates.has(shift.day)) dates.set(shift.day,[]);
    dates.get(shift.day)!.push(shift);
  }
  return Array.from(dates.entries()).sort(([a],[b])=>a.localeCompare(b));
}
