"use server";

import { requirePagePermission } from "@/lib/profile";
import { deleteTenantRow } from "@/lib/tenant-data";
import { friendlyError } from "@/lib/errors";
import { fieldKinds, isNumericField } from "@/lib/framework/dynamic-forms/model";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import { isCatalogKind, operations, type CatalogKind } from "@/lib/shared/workforce/catalog";
import { templateLink } from "./template-formulas";
import { catalogTables, readCatalogRows, readEditorCatalog } from "@/lib/shared/workforce/catalog-data";

export async function saveBasicData(kind: CatalogKind, id: string | null, form: FormData | null): Promise<ListMutationResult> {
  if (!isCatalogKind(kind) || (!id && !form)) return { ok: false, error: "Invalid record." };
  const page = kind === "template-fields" ? "workforce-templates" : kind === "type-activities" ? "employee-type-rules" : "workforce-" + kind;
  const { supabase } = await requirePagePermission(page, !form ? "delete" : id ? "update" : "create");
  const [table] = catalogTables[kind];
  let link;
  if (kind === "template-fields") {
    const catalog = await readEditorCatalog(supabase, kind);
    try {
      link = templateLink(catalog, id, form);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : "Check the formula." };
    }
  }
  if (!form && id) {
    const { error } = await deleteTenantRow(supabase, table, id);
    return error ? { ok: false, error } : { ok: true, notice: "Removed." };
  }
  const data = form!;
  const text = (key: string) => String(data.get(key) ?? "").trim();
  const ref = (key: string) => text(key) || null;
  const number = (key: string) => {
    if (!text(key)) return null;
    const result = Number(text(key));
    if (!Number.isFinite(result) || Math.abs(result) > 1e9) throw new Error("Enter a valid number.");
    return result;
  };
  let values: Record<string, unknown>;
  try {
    if (kind === "template-fields") {
      if (!link) throw new Error("Select a template.");
      values = link;
    } else if (kind === "type-activities") {
      values = { type_id: ref("type_id"), activity_id: ref("activity_id"),
        template_id: ref("template_id"), active: data.has("active") };
    } else {
      const name = text("name");
      if (!name || name.length > 100) throw new Error("Enter a name (up to 100 characters).");
      values = { name, active: data.has("active") };
      if (kind === "activities") values.template_id = ref("template_id");
      if (kind === "fields") {
        if (id && !data.has("active")) {
          const links = await readCatalogRows(supabase, "template-fields");
          if (links.some(link => link.formula?.split(" ").includes("@" + id)))
            throw new Error("Update formulas that use this field before deactivating it.");
        }
        const fieldKind = text("kind");
        if (!fieldKinds.includes(fieldKind as typeof fieldKinds[number])) throw new Error("Choose a field type.");
        const numeric = isNumericField(fieldKind);
        const options = fieldKind === "Choice" ? [...new Set(text("options").split("\n").map(v => v.trim()).filter(Boolean))] : [];
        if (options.length > 100 || options.some(v => v.length > 1000) || (fieldKind === "Choice" && !options.length))
          throw new Error("Enter up to 100 distinct choices.");
        const percentage = fieldKind === "Percentage";
        const minimum = numeric ? number("minimum") ?? (percentage ? 0 : null) : null;
        const maximum = numeric ? number("maximum") ?? (percentage ? 100 : null) : null;
        if (percentage && ((minimum ?? 0) < 0 || (maximum ?? 100) > 100)) throw new Error("Percentage bounds must be between 0 and 100.");
        if (minimum != null && maximum != null && minimum > maximum) throw new Error("Minimum exceeds maximum.");
        Object.assign(values, { kind: fieldKind, unit_id: numeric && !percentage ? ref("unit_id") : null, minimum, maximum, options });
      }
      if (kind === "indicators") {
        const operation = text("operation");
        if (!operations.includes(operation as typeof operations[number])) throw new Error("Choose a calculation.");
        const needsField = !["Hours", "Days", "Count"].includes(operation);
        const twoFields = ["Ratio", "ProductSum", "WeightedAverage"].includes(operation);
        const fieldId = needsField ? ref("field_id") : null;
        const secondId = twoFields ? ref("second_field_id") : null;
        // Verify field data types through the tenant-scoped client. The FKs
        // independently enforce tenant membership at the database boundary.
        for (const field of [fieldId, secondId]) {
          if (!field) continue;
          const { data: source } = await supabase.from("workforce_fields").select("kind").eq("id", field).maybeSingle();
          if (!source || !(operation === "PassRate" ? source.kind === "Boolean" : isNumericField(source.kind)))
            throw new Error("Select fields compatible with this calculation.");
        }
        if ((needsField && !fieldId) || (twoFields && (!secondId || fieldId === secondId))) throw new Error("Select the required measurement fields.");
        Object.assign(values, { template_id: ref("template_id"), activity_id: ref("activity_id"), operation,
          field_id: fieldId, second_field_id: secondId, factor: number("factor") ?? 1,
          direction: text("direction"), unit: text("unit").slice(0, 40) });
      }
    }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Check the form." };
  }
  const query = id ? supabase.from(table).update(values).eq("id", id) : supabase.from(table).insert(values);
  const { data: saved, error } = await query.select("id").maybeSingle();
  return error || !saved ? { ok: false, error: error ? friendlyError(error) : "Record is unavailable." }
    : { ok: true, notice: "Saved." };
}
