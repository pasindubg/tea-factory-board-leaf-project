import "server-only";
import type { requirePageAccess } from "@/lib/profile";
import type { Catalog, CatalogKind } from "./catalog";

type Db = Awaited<ReturnType<typeof requirePageAccess>>["supabase"];
export const catalogTables = {
  "employment-types": ["workforce_employment_types", "id,name,active"],
  departments: ["workforce_departments", "id,name,active"],
  designations: ["workforce_designations", "id,name,active"],
  locations: ["workforce_locations", "id,name,active"],
  units: ["workforce_units", "id,name,active"],
  templates: ["workforce_templates", "id,name,active"],
  fields: ["workforce_fields", "id,name,active,kind,unit_id,minimum,maximum,options"],
  "template-fields": ["workforce_template_fields", "id,template_id,field_id,required,editable,formula,position"],
  activities: ["workforce_activities", "id,name,active,template_id"],
  "type-activities": ["workforce_type_activities", "id,type_id,activity_id,template_id,active"],
  "performance-templates": ["workforce_performance_templates", "id,name,active"],
  indicators: ["workforce_indicators", "id,name,active,template_id,activity_id,operation,field_id,second_field_id,factor,direction,unit"],
} as const satisfies Record<CatalogKind, readonly [string, string]>;

export async function readCatalogRows<K extends CatalogKind>(db: Db, kind: K): Promise<Catalog[K]> {
  const [table, fields] = catalogTables[kind];
  const rows: unknown[] = [];
  for (;;) {
    const { data, count, error } = await db.from(table).select(fields, { count: "exact" })
      .order("id").range(rows.length, rows.length + 499);
    if (error || !data || count == null) throw new Error("Cannot load workforce basic data.");
    rows.push(...data);
    if (rows.length === count) {
      if (kind === "template-fields") {
        (rows as Catalog["template-fields"]).sort((a, b) => a.position - b.position || a.field_id.localeCompare(b.field_id));
      }
      return rows as Catalog[K];
    }
    if (!data.length || rows.length > count) throw new Error("Basic data changed. Refresh and retry.");
  }
}

// Basic data editors only need their own rows and the lists used for references.
const references: Partial<Record<CatalogKind, CatalogKind[]>> = {
  fields: ["units"],
  "template-fields": ["templates", "fields"],
  activities: ["templates"],
  "type-activities": ["activities", "templates"],
  indicators: ["performance-templates", "activities", "fields"],
};

export function readEditorCatalog(db: Db, kind: CatalogKind) {
  return readCatalog(db, [kind, ...(references[kind] ?? [])]);
}

export function readWorkCatalog(db: Db) {
  return readCatalog(db, ["activities", "type-activities", "templates", "template-fields", "fields", "units"]);
}

// Keep the shared editor shape stable. Unused lists stay empty and cost no queries.
export async function readCatalog(db: Db, requested: readonly CatalogKind[]): Promise<Catalog> {
  const kinds = Object.keys(catalogTables) as CatalogKind[];
  const values = await Promise.all(kinds.map(kind => requested.includes(kind) ? readCatalogRows(db, kind) : []));
  return Object.fromEntries(kinds.map((kind, index) => [kind, values[index]])) as Catalog;
}
