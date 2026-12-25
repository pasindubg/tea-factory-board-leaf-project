import { sql } from "drizzle-orm";
import { boolean,type AnyPgColumn,check,date,foreignKey,index,integer,jsonb,numeric,pgTable,text,unique,uniqueIndex,uuid } from "drizzle-orm/pg-core";
import { factories } from "./factories";
import { activities, departments, designations, employmentTypes, locations, reportingTemplates } from "./workforce";

const identity = () => ({
  id: uuid("id").defaultRandom().primaryKey(),
  factory: uuid("factory_id").notNull().references(() => factories.id),
});
const money = (key:string) => numeric(key,{precision:12,scale:2});
export const employeeTypes=pgTable("workforce_types",{
  ...identity(),name:text("name").notNull(),active:boolean("active").default(true).notNull(),general:boolean("general").default(true).notNull(),tea:boolean("tea").default(false).notNull(),rubber:boolean("rubber").default(false).notNull(),
},t=>[unique().on(t.factory,t.id),uniqueIndex("workforce_type_name").on(t.factory,sql`lower(${t.name})`),
  check("workforce_type_valid",sql`length(trim(name)) between 1 and 100 and (general or tea or rubber)`)]);
const typeLink=(t:{factory:AnyPgColumn;type:AnyPgColumn})=>foreignKey({columns:[t.factory,t.type],foreignColumns:[employeeTypes.factory,employeeTypes.id]}).onDelete("restrict");
export const workers = pgTable("workforce_employees",{
  ...identity(), name:text("name").notNull(), type:uuid("type_id").notNull(),
  code:text("code"), active:boolean("active").default(true).notNull(),
  employmentType:uuid("employment_type_id"), department:uuid("department_id"),
  designation:uuid("designation_id"), location:uuid("location_id"), joined:date("joined_on"),
}, t=>[
  foreignKey({columns:[t.factory,t.employmentType],foreignColumns:[employmentTypes.factory,employmentTypes.id]}).onDelete("restrict"),
  foreignKey({columns:[t.factory,t.department],foreignColumns:[departments.factory,departments.id]}).onDelete("restrict"),
  foreignKey({columns:[t.factory,t.designation],foreignColumns:[designations.factory,designations.id]}).onDelete("restrict"),
  foreignKey({columns:[t.factory,t.location],foreignColumns:[locations.factory,locations.id]}).onDelete("restrict"),
  unique().on(t.factory,t.code), typeLink(t),unique().on(t.factory,t.id),uniqueIndex("estate_name").on(t.factory,sql`lower(${t.name})`),
  check("estate_worker_fields",sql`length(trim(name)) between 1 and 100`),
]);
export const typeActivities = pgTable("workforce_type_activities", {
  ...identity(), type:uuid("type_id").notNull(), activity:uuid("activity_id").notNull(),
  template:uuid("template_id"), active:boolean("active").default(true).notNull(),
}, t=>[typeLink(t), unique().on(t.factory,t.type,t.activity),
  foreignKey({columns:[t.factory,t.activity],foreignColumns:[activities.factory,activities.id]}).onDelete("restrict"),
  foreignKey({columns:[t.factory,t.template],foreignColumns:[reportingTemplates.factory,reportingTemplates.id]}).onDelete("restrict")]);
const entry = () => ({...identity(),worker:uuid("worker_id").notNull(),day:date("day").notNull()});
type Ref = {factory:AnyPgColumn; worker:AnyPgColumn};
const link = (t:Ref) => foreignKey({columns:[t.factory,t.worker],foreignColumns:[workers.factory,workers.id]}).onDelete("restrict");
export const shifts=pgTable("workforce_shifts",{
  ...entry(),type:uuid("type_id").notNull(),
  activity:uuid("activity_id"), template:uuid("template_id"),
  fieldSnapshot:jsonb("field_snapshot").default(sql`'[]'::jsonb`).notNull(),
  measurements:jsonb("measurements").default(sql`'{}'::jsonb`).notNull(),
  crop:text("crop").default("General").notNull(),task:text("task").notNull(),start:integer("start_min").notNull(),
  duration:integer("duration").notNull(),unpaid:integer("unpaid").notNull(),note:text("note"),
  quality:integer("quality"),leaf:numeric("leaf"),litres:numeric("litres"),latex:numeric("latex"),
  drc:numeric("drc"),scrap:numeric("scrap"),wage:money("wage"),
},t=>[typeLink(t),link(t),
  foreignKey({columns:[t.factory,t.activity],foreignColumns:[activities.factory,activities.id]}).onDelete("restrict"),
  foreignKey({columns:[t.factory,t.template],foreignColumns:[reportingTemplates.factory,reportingTemplates.id]}).onDelete("restrict"),
  uniqueIndex("estate_one_wage").on(t.factory,t.worker,t.day).where(sql`wage is not null`),index("workforce_shifts_date").on(t.factory,t.day,t.worker),
  check("estate_time",sql`start_min between 0 and 1439 and duration between 1 and 1439 and unpaid >= 0 and unpaid < duration`),
  check("estate_yield",sql`length(trim(task)) between 1 and 100 and wage >= 0 and
  (activity_id is not null or (crop='Tea' and quality is not null and quality between 1 and 10 and leaf>=0 and litres is null and latex is null and drc is null and scrap is null)
  or (crop='General' and quality is null and leaf is null and litres is null and latex is null and drc is null and scrap is null) or (crop='Rubber' and quality is null and leaf is null and litres>=0 and latex>=0 and drc between 0 and 100 and scrap>=0 and (latex is null)=(drc is null)))`),
]);
export const rates=pgTable("payroll_rates",{
  ...identity(),day:date("day").notNull(),worker:uuid("worker_id"),type:uuid("type_id"),basis:text("basis").notNull(),base:money("base").notNull(),regular:integer("regular").notNull(),ot:money("ot").notNull(),
},t=>[link(t),typeLink(t),unique().on(t.factory,t.worker,t.day),unique().on(t.factory,t.type,t.day),check("rate_target",sql`num_nonnulls(worker_id,type_id)=1`),check("estate_rate",sql`regular between 1 and 1440 and ot>=0 and ((basis in ('Daily','Hourly') and base>0) or (basis='Ledger' and base=0))`)]);
export const adjustments=pgTable("payroll_adjustments",{
  ...entry(),kind:text("kind").notNull(),amount:money("amount").notNull(),note:text("note"),
},t=>[link(t),index("payroll_adjustments_date").on(t.factory,t.day),check("estate_adjustment",sql`kind in ('Allowance','Advance','Deduction') and amount>0`)]);
