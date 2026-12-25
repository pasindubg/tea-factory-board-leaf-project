import { compileFormula } from "@/lib/framework/dynamic-forms/formula";
import { isNumericField } from "@/lib/framework/dynamic-forms/model";
import type { Catalog, TemplateField } from "@/lib/shared/workforce/catalog";

export function entryMode(link: TemplateField) {
  return link.formula ? "Calculated" : link.editable ? "Manual" : "Write once";
}

export function templateLink(catalog: Catalog, id: string | null, data: FormData | null) {
  const links = catalog["template-fields"].filter(link => link.id !== id);
  const numeric = catalog.fields.filter(f => f.active && isNumericField(f.kind));
  let result;
  if (data) {
    const text = (key: string) => String(data.get(key) ?? "").trim();
    const mode = text("mode");
    if (!["Manual", "Write once", "Calculated"].includes(mode)) throw new Error("Select an entry mode.");
    const template_id = text("template_id"), field_id = text("field_id"), position = Number(text("position"));
    const sources = numeric.filter(field => links.some(link => link.template_id === template_id &&
      link.field_id === field.id && (!link.formula || link.position < position)));
    const formula = mode === "Calculated" ? compileFormula(text("formula"), sources) : null;
    if (formula && !numeric.some(f => f.id === field_id)) throw new Error("Calculated fields must be active and numeric.");
    result = { template_id, field_id, position, formula, required: data.has("required"), editable: mode !== "Write once" };
    links.push({ id: id ?? "", ...result });
  }
  const affected = [result?.template_id, catalog["template-fields"].find(link => link.id === id)?.template_id];
  for (const link of links) {
    if (!link.formula || !affected.includes(link.template_id)) continue;
    for (const token of link.formula.split(" ")) {
      if (!token.startsWith("@")) continue;
      const dependency = links.find(other => other.template_id === link.template_id && other.field_id === token.slice(1));
      if (!dependency || !numeric.some(f => f.id === dependency.field_id) ||
          (dependency.formula && dependency.position >= link.position))
        throw new Error("Keep referenced fields on this template and place calculated inputs before their results.");
    }
  }
  return result;
}
