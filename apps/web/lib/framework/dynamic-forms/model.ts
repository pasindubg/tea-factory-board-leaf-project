import { calculate } from "./formula";

export const fieldKinds = ["Decimal", "Integer", "Percentage", "Text", "Multiline text", "Boolean", "Date", "Time", "Date and time", "Email", "Phone", "Choice"] as const;
export type FieldKind = typeof fieldKinds[number];

export function isNumericField(kind: string): boolean {
  return kind === "Decimal" || kind === "Integer" || kind === "Percentage";
}

export type FieldDefinition = {
  id: string;
  name: string;
  kind: FieldKind;
  unit: string;
  minimum: number | null;
  maximum: number | null;
  options: string[];
  required: boolean;
  editable?: boolean;
  formula?: string;
};

export type FieldValue = string | number | boolean;
export type Measurements = Record<string, FieldValue>;

function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000") &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

const clock = /^([01]\d|2[0-3]):[0-5]\d$/;

function validText(field: FieldDefinition, raw: string) {
  switch (field.kind) {
    case "Choice": return field.options.includes(raw);
    case "Date": return validDate(raw);
    case "Time": return clock.test(raw);
    case "Date and time": return raw[10] === "T" && validDate(raw.slice(0, 10)) && clock.test(raw.slice(11));
    case "Email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
    case "Phone": return /^\+?[0-9() .-]+$/.test(raw) && /^[0-9]{3,15}$/.test(raw.replace(/\D/g, ""));
    default: return true;
  }
}

/** The server validates the same immutable field snapshot that renders the form. */
export function parseMeasurements(form: FormData, fields: readonly FieldDefinition[], previous?: Measurements, saved: readonly FieldDefinition[] = fields): Measurements {
  const values: Measurements = {};
  for (const field of fields) {
    if (field.formula) continue;
    if (previous && field.editable === false && saved.some(item => item.id === field.id)) {
      if (Object.hasOwn(previous, field.id)) values[field.id] = previous[field.id];
      continue;
    }
    const raw = String(form.get("field:" + field.id) ?? "").trim();
    if (!raw) {
      if (field.required) throw new Error("Enter " + field.name + ".");
      continue;
    }
    if (isNumericField(field.kind)) {
      const value = Number(raw);
      validateNumber(field, value);
      values[field.id] = value;
    } else if (field.kind === "Boolean") {
      if (raw !== "true" && raw !== "false") throw new Error("Choose yes or no for " + field.name + ".");
      values[field.id] = raw === "true";
    } else {
      if (raw.length > 1000 || !validText(field, raw)) {
        throw new Error("Enter a valid value for " + field.name + ".");
      }
      values[field.id] = raw;
    }
  }
  applyCalculations(fields, values);
  return values;
}

function validateNumber(field: FieldDefinition, value: number) {
  if (!Number.isFinite(value) || Math.abs(value) > 1e9 ||
      (field.kind === "Integer" && !Number.isInteger(value)) ||
      (field.kind === "Percentage" && (value < 0 || value > 100)) ||
      (field.minimum != null && value < Number(field.minimum)) ||
      (field.maximum != null && value > Number(field.maximum))) {
    throw new Error("Enter a valid value for " + field.name + ".");
  }
}

// Calculated dependencies must precede their consumers in display order.
export function applyCalculations(fields: readonly FieldDefinition[], values: Measurements, preview = false) {
  const errors: Record<string, string> = {};
  for (const field of fields) {
    if (!field.formula) continue;
    delete values[field.id];
    try {
      const result = calculate(field.formula, id => typeof values[id] === "number" ? values[id] : undefined);
      if (result == null) {
        if (field.required) throw new Error("Complete the input fields.");
        continue;
      }
      validateNumber(field, result);
      values[field.id] = result;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid result.";
      if (!preview) throw new Error(field.name + ": " + message);
      errors[field.id] = message;
    }
  }
  return errors;
}
