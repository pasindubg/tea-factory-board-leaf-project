import { expect, it } from "vitest";
import { calculateIndicator } from "./calculate";
import type { Indicator } from "@/lib/shared/workforce/catalog";
import type { Shift } from "@/lib/shared/workforce/model";

const first:Shift={id:"first",worker_id:"employee",day:"2026-12-01",type_id:"cleaner",
  activity_id:"cleaning",task:"Room service",template_id:"report",field_snapshot:[],
  measurements:{rooms:12,passed:true},start_min:480,duration:240,unpaid:0,wage:null,note:null};
const second:Shift={...first,id:"second",activity_id:"cleaning",day:"2026-12-02",
  measurements:{rooms:8,passed:false}};
const unreported:Shift={...first,id:"unreported",measurements:{}};
const other:Shift={...first,id:"other",activity_id:"admin",measurements:{rooms:100,passed:true}};
const indicator:Indicator={id:"productivity",name:"Rooms per hour",active:true,template_id:"results",
  activity_id:"cleaning",operation:"PerHour",field_id:"rooms",second_field_id:null,
  factor:1,unit:"rooms/h",direction:"Higher"};

it("calculates configured productivity for an arbitrary activity and excludes missing measurements",()=>{
  expect(calculateIndicator(indicator,[first,second,unreported,other])).toBe(2.5);
  expect(calculateIndicator({...indicator,operation:"PassRate",field_id:"passed",factor:100},[first,second,unreported,other])).toBe(50);
  expect(calculateIndicator(indicator,[unreported,other])).toBeNull();
});
