import type { Entitlement } from "./roles";
import type { TenantTable } from "./tenant-data";

type Product = Entitlement | "core";
export const tableProducts = {
  factories: "core", users: "core", user_profiles: "core", user_devices: "core",
  access_roles: "core", module_permissions: "core", role_page_permissions: "core",
  list_search_states: "core", list_search_locks: "core",
  BACKGROUND_JOB_RUNS: "auction", collectors: "leaf-handling", drivers: "leaf-handling",
  lines: "leaf-handling", line_drivers: "leaf-handling", payment_lines: "leaf-handling",
  payment_settings: "leaf-handling", payments: "leaf-handling", price_rates: "leaf-handling",
  quality_tiers: "leaf-handling", request_types: "leaf-handling", supplier_adjustments: "leaf-handling",
  supplier_messages: "leaf-handling", supplier_requests: "leaf-handling", supplier_registration_counters: "leaf-handling",
  supplier_tiers: "leaf-handling", suppliers: "leaf-handling", vehicles: "leaf-handling", weighings: "leaf-handling",
  tea_stock_reports: "production",
  auction_audit: "auction", auction_bundled_dispatch_invoices: "auction", auction_bundled_dispatches: "auction",
  auction_dispatch_lot_checks: "auction", auction_dispatch_bags: "auction", auction_dispatch_bag_events: "auction",
  auction_grade_aliases: "auction", auction_grades: "auction", auction_lots: "auction", auction_lot_sales: "auction",
  auction_lot_sales_current: "auction", auction_sales: "auction", auction_warehouses: "auction",
  bank_txns: "auction", broker_grade_thresholds: "auction", broker_rates: "auction", brokers: "auction",
  buyers: "auction", doc_imports: "auction", invoice_number_prefixes: "auction", invoice_prefix_exceptions: "auction",
  lot_invoices: "auction", marks: "auction", sale_lines: "auction", settlement_charges: "auction",
  settlements: "auction", valuations: "auction", vat_ledger: "auction",
} satisfies Record<TenantTable, Product>;

export const rpcProducts = {
  current_workspace_policy: "core", list_visible_staff_profiles: "core", update_own_username: "core",
  register_mobile_session: "core", approve_supplier_request: "leaf-handling",
  confirm_auction_valuation: "auction", enable_dispatch_bag_checks: "auction",
  start_dispatch_bag_checks: "auction", confirm_dispatch_bag: "auction",
} satisfies Record<string, Product>;

export const bucketProducts = {
  "supplier-documents": "leaf-handling", "auction-documents": "auction", "factory-branding": "core",
} satisfies Record<string, Product>;

export function assertProduct(modules: readonly Entitlement[], catalog: Record<string, Product>, key: string) {
  if (!Object.hasOwn(catalog, key) || (catalog[key] !== "core" && !modules.includes(catalog[key] as Entitlement))) {
    throw new Error("This operation is unavailable in this workspace.");
  }
}
