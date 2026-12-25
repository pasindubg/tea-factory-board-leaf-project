import type { InputSpec } from "@/components/inline-field";
import type { FieldDefinition, FieldValue } from "./model";

export const inputClass = "mt-1 block w-full min-w-0 rounded-lg border border-[var(--md-outline-variant)] bg-[var(--md-surface)] p-2";

export function measurementInput(field: FieldDefinition, value?: FieldValue): InputSpec {
  const base = {
    name: "field:" + field.id, value: String(value ?? ""), required: field.required,
    label: field.unit ? `${field.name} (${field.unit})` : field.name,
  };
  switch (field.kind) {
    case "Boolean":
    case "Choice": {
      const choices = field.kind === "Boolean"
        ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }]
        : field.options.map(option => ({ value: option, label: option }));
      return { ...base, choices: [{ value: "", label: "Choose" }, ...choices] };
    }
    case "Percentage":
      return { ...base, type: "number", min: field.minimum ?? 0, max: field.maximum ?? 100, step: "any" };
    case "Integer":
    case "Decimal":
      return { ...base, type: "number", min: field.minimum ?? -1e9, max: field.maximum ?? 1e9,
        step: field.kind === "Integer" ? 1 : "any" };
    case "Time": return { ...base, type: "time" };
    case "Date and time": return { ...base, type: "datetime-local" };
    case "Multiline text": return { ...base, type: "textarea", maxLength: 1000 };
    case "Email": return { ...base, type: "email", maxLength: 1000 };
    case "Phone": return { ...base, type: "tel", maxLength: 1000 };
    default:
      return { ...base, type: field.kind === "Date" ? "date" : "text", maxLength: 1000 };
  }
}
