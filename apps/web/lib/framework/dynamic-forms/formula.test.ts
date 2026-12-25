import { expect, it } from "vitest";
import { calculate, compileFormula, displayFormula } from "./formula";
import { parseMeasurements, type FieldDefinition } from "./model";

const numeric: FieldDefinition = { id: "x", name: "Produced", kind: "Decimal", unit: "", minimum: 0,
  maximum: null, required: false, options: [] };
const fields = [numeric, { ...numeric, id: "y", name: "Rejected" }];
it.each([
  ["[Produced] - [Rejected]", 68],
  ["[Produced] * [Rejected] / 100", 32],
  ["[Rejected] / [Produced] * 100", 32],
  ["-([Rejected] - 2) + 4 * 10", 10],
  ["1 / 3", 0.333333],
])("round trips %s through stable references", (source, expected) => {
  const formula = compileFormula(source, fields);
  expect(calculate(formula, id => id === "x" ? 100 : 32)).toBe(expected);
  const renamed = fields.map(f => ({ ...f, name: f.name + " units" }));
  expect(compileFormula(displayFormula(formula, renamed), renamed)).toBe(formula);
});
it.each(["[Unknown]", "2 3", "()", "[Produced] +", "alert(1)", "(1+2", "1)", "2**3"])("rejects %s", source => {
  expect(() => compileFormula(source, fields)).toThrow();
});
it("ignores forged results, supports chaining and validates output bounds", () => {
  const form = new FormData();
  form.set("field:x", "20");
  form.set("field:z", "999");
  const snapshot = [...fields, { ...numeric, id: "z", formula: "@x @y -" }, { ...numeric, id: "w", formula: "@z 2 *" }];
  expect(parseMeasurements(form, snapshot)).toEqual({ x: 20 });
  form.set("field:y", "4");
  expect(parseMeasurements(form, snapshot)).toEqual({ x: 20, y: 4, z: 16, w: 32 });
  form.set("field:y", "21");
  expect(() => parseMeasurements(form, snapshot)).toThrow();
  expect(() => calculate("1 0 /", () => undefined)).toThrow(/zero/);
});
it("allows newly appended write-once values on the first edit only", () => {
  const form = new FormData();
  form.set("field:x", "22");
  const snapshot = [{ ...numeric, editable: false }];
  expect(parseMeasurements(form, snapshot, {}, [])).toEqual({ x: 22 });
  expect(parseMeasurements(form, snapshot, { x: 5 }, snapshot)).toEqual({ x: 5 });
});
