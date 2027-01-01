import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, integer, jsonb, pgTable, text, timestamp, unique, uuid } from "drizzle-orm/pg-core";
import { factories } from "./factories";
import { workspaceModuleGrants } from "./workspaces";

// One granted process holds its current state in place. No row per execution.
export const automationProcesses = pgTable("automation_processes", {
  id: uuid("id").primaryKey().defaultRandom(),
  factoryId: uuid("factory_id").notNull().references(() => factories.id),
  module: text("module").notNull().default("scheduled-automations"),
  programKey: text("program_key").notNull(),
  label: text("label").notNull(),
  runnerLogin: text("runner_login").notNull().unique(),
  enabled: boolean("enabled").notNull().default(false),
  intervalMinutes: integer("interval_minutes").notNull().default(5),
  revision: uuid("revision").notNull().defaultRandom(),
  nextDueAt: timestamp("next_due_at", {withTimezone:true}),
  lease: uuid("lease"),
  leaseUntil: timestamp("lease_until", {withTimezone:true}),
  sourceAt: timestamp("source_at", {withTimezone:true}),
  latest: jsonb("latest"),
  lastSuccessAt: timestamp("last_success_at", {withTimezone:true}),
  lastFailureAt: timestamp("last_failure_at", {withTimezone:true}),
}, t => [
  unique("automation_factory_program").on(t.factoryId, t.programKey),
  foreignKey({name: "automation_module_grant_fk", columns: [t.factoryId, t.module], foreignColumns: [workspaceModuleGrants.factoryId, workspaceModuleGrants.module]}).onDelete("cascade"),
  check("automation_module", sql`${t.module} = 'scheduled-automations'`),
  check("automation_key", sql`${t.programKey} ~ '^[a-z][a-z0-9-]{0,47}$'`),
  check("automation_label", sql`length(trim(${t.label})) between 1 and 80`),
  check("automation_login", sql`left(${t.runnerLogin}, 41) = 'blm_run_' || replace(${t.factoryId}::text, '-', '') || '_' and ${t.runnerLogin} ~ '^blm_run_[a-z0-9_]{1,48}$'`),
  check("automation_interval", sql`${t.intervalMinutes} between 5 and 60 and ${t.intervalMinutes} % 5 = 0`),
  check("automation_lease", sql`(${t.lease} is null) = (${t.leaseUntil} is null)`),
  check("automation_latest", sql`(${t.sourceAt} is null) = (${t.latest} is null) and (${t.latest} is null or (jsonb_typeof(${t.latest}) = 'object' and octet_length(${t.latest}::text) <= 16384))`),
]);
