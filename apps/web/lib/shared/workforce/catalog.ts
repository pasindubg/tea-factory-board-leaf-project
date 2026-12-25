import type { FieldDefinition, FieldKind } from "@/lib/framework/dynamic-forms/model";

export type Named = { id: string; name: string; active: boolean };
export type ReportingField = Named & {
  kind: FieldKind; unit_id: string | null;
  minimum: number | null; maximum: number | null; options: string[];
};
export type TemplateField = {
  id: string; template_id: string; field_id: string; required: boolean; editable: boolean; formula?: string | null; position: number;
};
export type Activity = Named & { template_id: string | null };
export type TypeActivity = {
  id: string; type_id: string; activity_id: string; template_id: string | null; active: boolean;
};
export const operations = ["Hours", "Days", "Count", "Sum", "Average", "PerHour", "PerDay", "Ratio", "ProductSum", "WeightedAverage", "PassRate"] as const;
export type Operation = typeof operations[number];
export type Indicator = Named & {
  template_id: string; activity_id: string | null; operation: Operation;
  field_id: string | null; second_field_id: string | null;
  factor: number; direction: "Higher" | "Lower" | "None"; unit: string;
};

export type Catalog = {
  "employment-types": Named[];
  departments: Named[];
  designations: Named[];
  locations: Named[];
  units: Named[];
  templates: Named[];
  fields: ReportingField[];
  "template-fields": TemplateField[];
  activities: Activity[];
  "type-activities": TypeActivity[];
  "performance-templates": Named[];
  indicators: Indicator[];
};
export type CatalogKind = keyof Catalog;

// Shared navigation and resource identities. SQL projections live on the server.
export const definitions = {
  "employment-types": "Employment Types",
  departments: "Departments",
  designations: "Designations",
  locations: "Work Locations",
  units: "Units of Measure",
  fields: "Reporting Fields",
  templates: "Work Reporting Templates",
  "template-fields": "Template Fields",
  activities: "Activities",
  "type-activities": "Employee Type Rules",
  "performance-templates": "Performance Templates",
  indicators: "Performance Indicators",
} satisfies Record<CatalogKind, string>;

export function isCatalogKind(value: string): value is CatalogKind {
  return Object.hasOwn(definitions, value);
}

export function allowedActivities(catalog: Catalog, typeId?: string): TypeActivity[] {
  return catalog["type-activities"].filter(rule => rule.active && rule.type_id === typeId &&
    catalog.activities.some(activity => activity.id === rule.activity_id &&
      activity.active && activeTemplate(catalog, rule.template_id ?? activity.template_id)));
}

function activeTemplate(catalog: Catalog, id: string | null) {
  return !id || catalog.templates.some(template => template.id === id && template.active);
}

export function fieldsFor(catalog: Catalog, rule?: TypeActivity): FieldDefinition[] {
  if (!rule) return [];
  const activity = catalog.activities.find(item => item.id === rule.activity_id);
  const template = rule.template_id ?? activity?.template_id;
  return catalog["template-fields"].filter(link => link.template_id === template)
    .sort((a, b) => a.position - b.position || a.field_id.localeCompare(b.field_id))
    .flatMap(link => {
      const field = catalog.fields.find(item => item.id === link.field_id && item.active);
      if (!field) return [];
      return [{ id: field.id, name: field.name, kind: field.kind, required: link.required, editable: link.editable,
        ...(link.formula ? { formula: link.formula } : {}),
        unit: field.kind === "Percentage" ? "%" : catalog.units.find(unit => unit.id === field.unit_id)?.name ?? "",
        minimum: field.minimum, maximum: field.maximum, options: field.options }];
    });
}

// An edit retains the original definitions, including write locks and formula versions.
export function shiftFields(catalog: Catalog, rule?: TypeActivity, saved?: FieldDefinition[]) {
  const current = fieldsFor(catalog, rule);
  if (!saved) return current;
  const known = new Set(saved.map(field => field.id));
  return [...saved, ...current.filter(field => !known.has(field.id))];
}
