import {expect,it} from "vitest";
import {calculate} from "@/lib/modules/payroll/calculate";
import {calculateIndicator} from "@/lib/modules/workforce/performance/calculate";
import type { Indicator } from "./catalog";
import {type Records,type Shift,type Rate,monthBounds} from "./model";

const worker={id:"w",name:"Worker",type_id:"new-type"};
const day="2026-11-01";
const shift:Shift={id:"a",day,worker_id:"w",type_id:"old-type",activity_id:"rubber",task:"Block 1",
  start_min:330,duration:330,unpaid:30,template_id:null,field_snapshot:[],measurements:{litres:14,latex:14.6,drc:32,scrap:1.2},wage:null,note:null};
const rate:Rate={id:"r",worker_id:null,type_id:"old-type",day,basis:"Daily",base:2500,regular:480,ot:350};
const data:Records={types:[],employees:[worker],shifts:[shift,{...shift,id:"b",activity_id:"plucking",task:"Plucking",start_min:660,
  duration:270,unpaid:0,measurements:{leaf:22.5,quality:8}}],rates:[rate],adjustments:[]};

it("counts a single date and applies one threshold across crops, including unpaid breaks",()=>{
  expect(calculate(worker,data)).toMatchObject({minutes:570,regular:480,overtime:90,net:302500});
  expect(calculate(worker,{...data,shifts:[shift]}).net).toBe(250000);
  const indicator:Indicator={id:"dry",name:"Dry weight",active:true,template_id:"p",activity_id:"rubber",
    operation:"ProductSum",field_id:"latex",second_field_id:"drc",factor:0.01,direction:"Higher",unit:"kg"};
  expect(calculateIndicator(indicator,data.shifts)).toBeCloseTo(4.672);
  expect(calculateIndicator({...indicator,operation:"WeightedAverage",field_id:"drc",second_field_id:"latex",factor:1},data.shifts)).toBe(32);
  expect(calculateIndicator({...indicator,operation:"Sum",activity_id:"plucking",field_id:"leaf",second_field_id:null,factor:1},data.shifts)).toBe(22.5);
  expect(calculateIndicator({...indicator,operation:"Days",activity_id:null,field_id:null,second_field_id:null,factor:1},data.shifts)).toBe(1);
});
it("applies effective personal overrides, allowances, advances and deductions in cents",()=>{
  const personal:Rate={...rate,worker_id:"w",type_id:null,basis:"Hourly",base:300};
  const result=calculate(worker,{...data,rates:[rate,personal,{...personal,day:"2026-11-02",base:1000}],
    adjustments:(["Allowance","Advance","Deduction"] as const).map((kind,i)=>({id:kind,day,worker_id:"w",kind,amount:[150,100,20][i],note:null}))});
  expect(result.net).toBe(295500);
});
it("blocks missing or duplicate ledger wages and accidental manual wages",()=>{
  const ledger={...data,rates:[{...rate,basis:"Ledger" as const,base:0}]};
  const paid={...shift,wage:1250};
  expect(calculate(worker,ledger).net).toBeNull();
  expect(calculate(worker,{...ledger,shifts:[paid,paid]}).net).toBeNull();
  expect(calculate(worker,{...ledger,shifts:[paid]}).net).toBe(125000);
  expect(calculate(worker,{...data,shifts:[paid]}).net).toBeNull();
  expect(calculate(worker,{...data,rates:[]}).net).toBeNull();
});
it("rounds hourly amounts independently on each work date",()=>{
  const late={...shift,start_min:1390,duration:50,unpaid:30};
  expect(calculate(worker,{...data,shifts:[late,{...late,day:"2026-11-02"}],rates:[{...rate,basis:"Hourly",base:100}]}).net).toBe(6666);
  expect(monthBounds("2026-12").until).toBe("2027-01-01");
  expect(()=>monthBounds("2026-13")).toThrow();
});

it("uses the selected type ID for pay regardless of name and reporting fields",()=>{
  const type={id:"packing",name:"Packing team",active:true};
  const shifts=[{...shift,type_id:type.id,activity_id:"packing-task"}];
  const rates=[rate,{...rate,id:"packing-rule",type_id:type.id,basis:"Hourly" as const,regular:240,base:200,ot:300}];
  expect(calculate(worker,{...data,shifts,rates})).toMatchObject({regular:240,overtime:60,net:110000});
  expect(calculate(worker,{...data,shifts} ).net).toBeNull();
});

const daily={...rate,pay_type_id:"d",base:1500,ot:200};
const hourly={...rate,pay_type_id:"h",basis:"Hourly" as const,base:300,ot:400};
const both:Records={...data,employees:[{...worker,pay_type_id:"h"}],rates:[daily,hourly],
  shifts:[...data.shifts.map(row=>({...row,pay_type_id:"d"})),{...shift,day:"2026-11-02",pay_type_id:"h"}]};
const change={id:"change",day,worker_id:"w",revision:1,actor_id:"owner",recorded_at:day,
  reason:"Correction",pay_type_id:"h",wage:null};
it("pays the same employee by day and by hour on different dates, independently of the current default",()=>{
  const result=calculate(both.employees[0],both);
  expect(result.days.map(d=>d.gross)).toEqual([180000,150000]);
  expect(result.net).toBe(330000);
  const personal={...hourly,type_id:null,worker_id:"w",base:350};
  const rates=[...both.rates,personal,{...personal,day:"2026-11-03",base:999}];
  expect(calculate(worker,{...both,rates}).net).toBe(355000);
  expect(calculate(worker,{...both,rates,overrides:[change]}).days[0]).toMatchObject({gross:340000,source:"Employee"});
  expect(calculate(worker,{...both,rates,overrides:[{...change,revision:2,pay_type_id:null},change]}).net).toBe(355000);
});
it("blocks ambiguous, conflicting and missing matches without falling back to the wrong basis",()=>{
  expect(calculate(worker,{...both,shifts:data.shifts}).issue).toBe("Choose a pay type");
  expect(calculate(worker,{...both,rates:[hourly]}).net).toBeNull();
  expect(calculate(worker,{...both,shifts:[both.shifts[0],{...shift,pay_type_id:"h"}]}).net).toBeNull();
});
it("uses a single override wage across all shifts, with one overtime threshold",()=>{
  const rates=[...both.rates,{...daily,base:0,pay_type_id:"l",basis:"Ledger" as const}];
  expect(calculate(worker,{...both,rates,overrides:[{...change,pay_type_id:"l",wage:1250}]}).days[0].gross).toBe(155000);
});

it("pays four hours on each side of midnight independently by date",()=>{
  const shifts=[
    {...shift,start_min:1200,duration:240,unpaid:0,pay_type_id:"h"},
    {...shift,id:"next",day:"2026-11-02",start_min:0,duration:240,unpaid:0,pay_type_id:"h"},
  ];
  const result=calculate(worker,{...both,shifts});
  expect(result.days.map(d=>[d.minutes,d.gross])).toEqual([[240,120000],[240,120000]]);
  expect(calculate(worker,{...both,shifts:shifts.map(s=>({...s,pay_type_id:"d"}))}).net).toBe(300000);
  expect(calculate(worker,{...both,shifts:[shifts[0],{...shifts[1],pay_type_id:"d"}]}).net).toBe(270000);
});

it("flags legacy overnight times in open payroll and preserves closed payroll",()=>{
  const legacy={...data,shifts:[{...shift,start_min:1200,duration:480,unpaid:0}]};
  expect(calculate(worker,legacy).net).toBeNull();
  expect(calculate(worker,{...legacy,closed:"2026-12-01"}).net).toBe(250000);
});
