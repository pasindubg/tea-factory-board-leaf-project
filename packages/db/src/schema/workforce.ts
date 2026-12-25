import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, integer, numeric, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { factories } from "./factories";

export const workforceIdentity = () => ({
  id: uuid("id").defaultRandom().primaryKey(),
  factory: uuid("factory_id").notNull().references(() => factories.id),
});

export const named = () => ({
  ...workforceIdentity(),
  name: text("name").notNull(),
  active: boolean("active").default(true).notNull(),
});

type NamedColumns = { factory: import("drizzle-orm/pg-core").AnyPgColumn; id: import("drizzle-orm/pg-core").AnyPgColumn; name: import("drizzle-orm/pg-core").AnyPgColumn };
const namedConstraints = (t: NamedColumns) => [unique().on(t.factory, t.id), unique().on(t.factory, t.name), check("name_present", sql`length(trim(${t.name})) between 1 and 100`)];
export const employmentTypes = pgTable("workforce_employment_types", named(), namedConstraints);
export const departments = pgTable("workforce_departments", named(), namedConstraints);
export const designations = pgTable("workforce_designations", named(), namedConstraints);
export const locations = pgTable("workforce_locations", named(), namedConstraints);
export const units = pgTable("workforce_units", named(), namedConstraints);
export const reportingTemplates = pgTable("workforce_templates", named(), namedConstraints);
export const performanceTemplates = pgTable("workforce_performance_templates", named(), namedConstraints);

export const reportingFields = pgTable("workforce_fields", {
  ...named(),
  kind: text("kind").notNull(),
  unit: uuid("unit_id"),
  minimum: numeric("minimum"),
  maximum: numeric("maximum"),
  options: text("options").array().notNull().default(sql`ARRAY[]::text[]`),
}, t => [
  ...namedConstraints(t),
  foreignKey({ columns: [t.factory, t.unit], foreignColumns: [units.factory, units.id] }).onDelete("restrict"),
  check("field_kind", sql`kind in ('Decimal','Integer','Percentage','Text','Multiline text','Boolean','Date','Time','Date and time','Email','Phone','Choice')`),
  check("field_range", sql`minimum <= maximum and abs(minimum) <= 1000000000 and abs(maximum) <= 1000000000`),
  check("percentage_range", sql`kind <> 'Percentage' or (unit_id is null and coalesce(minimum, 0) between 0 and 100 and coalesce(maximum, 100) between 0 and 100 and coalesce(minimum, 0) <= coalesce(maximum, 100))`),
  check("field_options", sql`(kind = 'Choice' and cardinality(options) between 1 and 100) or (kind <> 'Choice' and cardinality(options) = 0)`),
]);

export const templateFields = pgTable("workforce_template_fields", {
  ...workforceIdentity(),
  template: uuid("template_id").notNull(),
  field: uuid("field_id").notNull(),
  required: boolean("required").default(false).notNull(),
  formula: text("formula"),
  editable: boolean("editable").default(true).notNull(),
  position: integer("position").default(0).notNull(),
}, t => [
  unique().on(t.factory, t.template, t.field),
  foreignKey({ columns: [t.factory, t.template], foreignColumns: [reportingTemplates.factory, reportingTemplates.id] }).onDelete("restrict"),
  foreignKey({ columns: [t.factory, t.field], foreignColumns: [reportingFields.factory, reportingFields.id] }).onDelete("restrict"),
  check("template_formula", sql`formula is null or (editable and length(formula) between 1 and 4096 and cardinality(string_to_array(formula,' ')) <= 100)`),
  check("template_field_position", sql`position between 0 and 9999`),
]);

export const activities = pgTable("workforce_activities", {
  ...named(),
  template: uuid("template_id"),
}, t => [
  ...namedConstraints(t),
  foreignKey({ columns: [t.factory, t.template], foreignColumns: [reportingTemplates.factory, reportingTemplates.id] }).onDelete("restrict"),
]);

export const performanceIndicators = pgTable("workforce_indicators", {
  ...named(),
  template: uuid("template_id").notNull(),
  activity: uuid("activity_id"),
  operation: text("operation").notNull(),
  field: uuid("field_id"),
  secondField: uuid("second_field_id"),
  factor: numeric("factor").default("1").notNull(),
  direction: text("direction").default("Higher").notNull(),
  unit: text("unit").default("").notNull(),
}, t => [
  ...namedConstraints(t),
  foreignKey({ columns: [t.factory, t.template], foreignColumns: [performanceTemplates.factory, performanceTemplates.id] }).onDelete("restrict"),
  foreignKey({ columns: [t.factory, t.activity], foreignColumns: [activities.factory, activities.id] }).onDelete("restrict"),
  foreignKey({ columns: [t.factory, t.field], foreignColumns: [reportingFields.factory, reportingFields.id] }).onDelete("restrict"),
  foreignKey({ columns: [t.factory, t.secondField], foreignColumns: [reportingFields.factory, reportingFields.id] }).onDelete("restrict"),
  check("indicator_operation", sql`operation in ('Hours','Days','Count','Sum','Average','PerHour','PerDay','Ratio','ProductSum','WeightedAverage','PassRate')`),
  check("indicator_fields", sql`(field_id is null) = (operation in ('Hours','Days','Count')) and (second_field_id is not null) = (operation in ('Ratio','ProductSum','WeightedAverage')) and (second_field_id is null or second_field_id <> field_id)`),
  check("indicator_factor", sql`factor > 0 and factor <= 1000000 and direction in ('Higher','Lower','None')`),
]);
