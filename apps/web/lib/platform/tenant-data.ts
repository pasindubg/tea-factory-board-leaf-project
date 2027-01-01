import { assertProduct, tableProducts, rpcProducts, bucketProducts } from "./resources";
import type { Entitlement } from "./roles";
import type { createClient } from "@/lib/supabase/server";
import { friendlyDeleteError } from "@/lib/errors";

type Supabase = Awaited<ReturnType<typeof createClient>>;
type FromBuilder = ReturnType<Supabase["from"]>;

const FACTORY_SCOPED_TABLES = new Set([
  "automation_processes",
  "auction_audit",
  "auction_bundled_dispatch_invoices",
  "BACKGROUND_JOB_RUNS",
  "auction_bundled_dispatches",
  "auction_dispatch_lot_checks",
  "auction_dispatch_bags",
  "auction_dispatch_bag_events",
  "auction_grade_aliases",
  "workforce_employment_types",
  "workforce_departments",
  "workforce_designations",
  "workforce_locations",
  "workforce_units",
  "workforce_templates",
  "workforce_fields",
  "workforce_template_fields",
  "workforce_activities",
  "workforce_type_activities",
  "workforce_performance_templates",
  "workforce_indicators",
  "workforce_pay_types", "payroll_overrides", "payroll_periods",
  "workforce_types", "workforce_employees", "workforce_shifts", "payroll_rates", "payroll_adjustments",
  "tea_stock_reports",
  "auction_grades",
  "auction_lots",
  "auction_lot_sales",
  "auction_lot_sales_current",
  "auction_sales",
  "auction_warehouses",
  "access_roles",
  "bank_txns",
  "broker_grade_thresholds",
  "broker_rates",
  "brokers",
  "buyers",
  "collectors",
  "doc_imports",
  "drivers",
  "invoice_number_prefixes",
  "invoice_prefix_exceptions",
  "line_drivers",
  "lines",
  "list_search_locks",
  "list_search_states",
  "lot_invoices",
  "marks",
  "module_permissions",
  "payment_lines",
  "payment_settings",
  "payments",
  "price_rates",
  "quality_tiers",
  "request_types",
  "role_page_permissions",
  "sale_lines",
  "settlement_charges",
  "settlements",
  "supplier_adjustments",
  "supplier_messages",
  "supplier_requests",
  "supplier_registration_counters",
  "supplier_tiers",
  "suppliers",
  "user_devices",
  "user_profiles",
  "users",
  "valuations",
  "vat_ledger",
  "vehicles",
  "weighings",
] as const);

const FACTORY_ROOT_TABLES = new Set(["factories"] as const);

export type TenantTable =
  | (typeof FACTORY_SCOPED_TABLES extends Set<infer T> ? T : never)
  | (typeof FACTORY_ROOT_TABLES extends Set<infer T> ? T : never);

type TenantScope = {
  factoryId: string;
  actorUserId: string;
  modules: readonly Entitlement[];
};

type FilterBuilder = {
  eq(column: string, value: string): unknown;
};

function applyTenantFilter<T>(query: T, table: string, scope: TenantScope): T {
  const filterable = query as T & FilterBuilder;
  if (FACTORY_SCOPED_TABLES.has(table as never)) {
    return filterable.eq("factory_id", scope.factoryId) as T;
  }
  return filterable.eq("id", scope.factoryId) as T;
}

function tenantValues(values: unknown, factoryId: string): unknown {
  if (Array.isArray(values)) {
    return values.map((value) => tenantValues(value, factoryId));
  }
  if (values && typeof values === "object") {
    return { ...(values as Record<string, unknown>), factory_id: factoryId };
  }
  return values;
}

function scopedFrom(supabase: Supabase, table: TenantTable, scope: TenantScope): FromBuilder {
  const gradeLookup = table === "auction_grades" && scope.modules.includes("production");
  if (!gradeLookup) assertProduct(scope.modules, tableProducts, table);
  const source = supabase.from(table);
  return new Proxy(source, {
    get(target, property, receiver) {
      const member = Reflect.get(target, property, receiver);
      if (typeof member !== "function") return member;

      if (gradeLookup && property !== "select") assertProduct(scope.modules, tableProducts, table);
      if (property === "select" || property === "delete") {
        return (...args: unknown[]) => applyTenantFilter(Reflect.apply(member, target, args), table, scope);
      }

      if (property === "update") {
        return (values: unknown, ...args: unknown[]) => {
          // Process ownership is immutable. Scope the WHERE clause and send
          // only the columns the tenant role can actually edit.
          if (table === "automation_processes") {
            if (!values || typeof values !== "object" || Array.isArray(values) ||
                Object.keys(values).some(key => key !== "enabled" && key !== "interval_minutes")) {
              throw new Error("Only automation schedule settings can be updated.");
            }
            return applyTenantFilter(Reflect.apply(member, target, [values, ...args]), table, scope);
          }
          const scopedValues = FACTORY_SCOPED_TABLES.has(table as never)
            ? tenantValues(values, scope.factoryId)
            : values;
          return applyTenantFilter(Reflect.apply(member, target, [scopedValues, ...args]), table, scope);
        };
      }

      if (property === "insert" || property === "upsert") {
        return (values: unknown, ...args: unknown[]) => {
          if (!FACTORY_SCOPED_TABLES.has(table as never)) {
            throw new Error(`Tenant inserts are not supported for root table: ${table}`);
          }
          return Reflect.apply(member, target, [tenantValues(values, scope.factoryId), ...args]);
        };
      }

      return member.bind(target);
    },
  }) as FromBuilder;
}

/**
 * Adds the application-level tenant boundary to the signed-in Supabase client.
 * RLS remains authoritative; this wrapper is the belt-and-suspenders predicate
 * used by every server page and action after profile resolution.
 */
export function withTenantDataScope(supabase: Supabase, scope: TenantScope): Supabase {
  if (!scope.factoryId || !scope.actorUserId || !Array.isArray(scope.modules)) throw new Error("Missing workspace context.");
  const client = new Proxy(supabase, {
    get(target, property, receiver) {
      if (property === "rpc") {
        return (name: string, ...args: unknown[]) => {
          assertProduct(scope.modules, rpcProducts, name);
          return Reflect.apply(target.rpc, target, [name, ...args]);
        };
      }
      if (property === "schema" || property === "storage" || property === "functions" || property === "rest") {
        throw new Error("Use a registered workspace resource.");
      }
      if (property === "from") {
        return (table: string) => {
          if (!FACTORY_SCOPED_TABLES.has(table as never) && !FACTORY_ROOT_TABLES.has(table as never)) {
            throw new Error(`Tenant data access is not registered for table: ${table}`);
          }
          return scopedFrom(target, table as TenantTable, scope);
        };
      }

      const member = Reflect.get(target, property, receiver);
      return typeof member === "function" ? member.bind(target) : member;
    },
  }) as Supabase;
  contexts.set(client, scope);
  return client;
}

const contexts = new WeakMap<object, TenantScope>();
export function assertStorageAccess(client: object, factoryId: string, bucket: string) {
  const scope = contexts.get(client);
  if (!scope || scope.factoryId !== factoryId) throw new Error("Storage requires a matching workspace.");
  assertProduct(scope.modules, bucketProducts, bucket);
}

/**
 * Deletes one tenant-owned row. PostgreSQL owns relationship behavior: foreign
 * keys declared ON DELETE CASCADE remove their child rows atomically, while
 * restrictive foreign keys return a readable dependent-record error.
 */
export async function deleteTenantRow(supabase: Supabase, table: TenantTable, id: string) {
  const { data, error } = await supabase
    .from(table)
    .delete()
    .eq("id", id)
    .select("id")
    .maybeSingle();

  if (error) return { error: friendlyDeleteError(error) };
  if (!data) {
    return {
      error: "This record was not found or you do not have permission to delete it.",
    };
  }
  return { error: null };
}
