import { sql } from "drizzle-orm";
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { factories } from "./factories";

export const workspaceSettings = pgTable("workspace_settings", {
  factoryId: uuid("factory_id").primaryKey().references(() => factories.id, { onDelete: "cascade" }),
  slug: text("slug").notNull().unique(),
  active: boolean("active").notNull().default(true),
}, (t) => [check("workspace_slug_format", sql`${t.slug} ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$'`)]);

export const workspaceModuleGrants = pgTable("workspace_module_grants", {
  factoryId: uuid("factory_id").notNull().references(() => workspaceSettings.factoryId, { onDelete: "cascade" }),
  module: text("module").notNull(),
}, (t) => [
  primaryKey({ columns: [t.factoryId, t.module] }),
  check("workspace_module_known", sql`${t.module} in ('leaf-handling', 'auction', 'production', 'accounts', 'employees', 'payroll', 'scheduled-automations')`),
]);

export const workspaceSecurityPolicies = pgTable("workspace_security_policies", {
  factoryId: uuid("factory_id").primaryKey().references(() => workspaceSettings.factoryId, { onDelete: "cascade" }),
  requireMfa: boolean("require_mfa").notNull().default(true),
  requireDeviceApproval: boolean("require_device_approval").notNull().default(true),
  maxDevices: integer("max_devices").notNull().default(2),
  maxSessions: integer("max_sessions").notNull().default(1),
}, (t) => [
  check("workspace_max_devices_positive", sql`${t.maxDevices} > 0`),
  check("workspace_max_sessions_positive", sql`${t.maxSessions} > 0`),
]);

export const workspacePolicyAudit = pgTable("workspace_policy_audit", {
  id: uuid("id").primaryKey().defaultRandom(),
  factoryId: uuid("factory_id").notNull().references(() => factories.id),
  relation: text("relation").notNull(),
  operation: text("operation").notNull(),
  databaseRole: text("database_role").notNull(),
  before: jsonb("before"),
  after: jsonb("after"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("workspace_policy_audit_factory_time").on(t.factoryId, t.createdAt)]);
