import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { draftColumns, type EntityListColumn } from "@/components/entity-list";
import { InlineCell, InlineDraft, type Draft } from "@/components/inline-field";
import { Employees } from "@/lib/modules/workforce/employees/lists";
import { basicDataColumns } from "@/lib/modules/workforce/basic-data/screen";
import { workColumns } from "@/lib/modules/workforce/work-reporting/editor";
import { PayRules } from "@/lib/modules/payroll/lists";
import { definitions, type Catalog, type CatalogKind } from "./catalog";
import type { Employee, Rate, Shift } from "./model";

vi.mock("@/lib/framework/lists/list-lov-action", () => ({ fetchLovOptions: vi.fn() }));
vi.mock("@/lib/modules/workforce/employees/actions", () => ({ saveEmployee: vi.fn(), saveEmployeeType: vi.fn() }));
vi.mock("@/lib/modules/workforce/basic-data/actions", () => ({ saveBasicData: vi.fn() }));
vi.mock("@/lib/modules/payroll/actions", () => ({ savePayRule: vi.fn(), saveAdjustment: vi.fn() }));


beforeAll(() => vi.stubGlobal("React", React));
afterAll(() => vi.unstubAllGlobals());

const month = "2026-02";
const types = [{ id: "t", name: "Cleaner" }];
const employees = [{ id: "e", name: "Example", code: "001", type_id: "t", active: false }];
const catalog: Catalog = {
  departments: [], designations: [], locations: [], "employment-types": [], units: [], indicators: [],
  "performance-templates": [], templates: [{ id: "form", active: true, name: "Daily" }],
  fields: [{ id: "qty", name: "Rooms", kind: "Integer", minimum: 0, maximum: 30, active: true, options: [], unit_id: null }],
  "template-fields": [{ id: "link", template_id: "form", field_id: "qty", required: true, editable: true, position: 1 }],
  activities: [{ id: "a", name: "Clean", active: true, template_id: "form" },
    { id: "b", name: "Pack", active: true, template_id: null }],
  "type-activities": [{ id: "rule", type_id: "t", activity_id: "a", template_id: null, active: true }],
};

function render<Row>(columns: EntityListColumn<Row>[], row?: Row) {
  const children = columns.map(column => createElement(InlineCell<Row>, { key: column.key, column, row, formId: "draft" }));
  return renderToStaticMarkup(createElement(InlineDraft, null, children));
}

function field<Row>(columns: EntityListColumn<Row>[], key: string, changes: Draft<Row>["changes"], row?: Row) {
  const input = columns.find(column => column.key === key)?.input;
  return typeof input === "function" ? input({ row, changes }) : input;
}

describe("inline workforce drafts", () => {
  it("uses the same employee fields on create and edit, separating labels from stored IDs", () => {
    const columns: EntityListColumn<Employee>[] = Employees({ employees, types, month, catalog }).props.columns;
    const draft = render(columns);
    const edit = render(columns, employees[0]);
    expect(draft.match(/role="combobox"/g)).toHaveLength(5);
    expect(draft).toContain('checked=""');
    expect(edit).not.toContain('checked=""');
    expect(edit).toContain('value="001"');
    expect(edit).toContain('value="Cleaner"');
    expect(edit).toMatch(/<input [^>]*form="draft"[^>]*name="type_id"[^>]*value="t"/);
    expect(edit.match(/name="type_id"/g)).toHaveLength(1);
  });

  it.each(Object.keys(definitions) as CatalogKind[])("renders a usable %s draft with distinct form names", kind => {
    const html = render(basicDataColumns(kind, catalog, types));
    const names = [...html.matchAll(/ name="([^"]+)"/g)].map(match => match[1]);
    expect(names.length).toBeGreaterThan(0);
    expect(new Set(names).size).toBe(names.length);
    for (const control of html.match(/<(?:input|select|textarea) [^>]+>/g) ?? []) {
      expect(control).toContain('form="draft"');
    }
  });

  it("switches between numeric and choice settings and between payroll targets", () => {
    const fields = basicDataColumns("fields", catalog, types);
    expect(field(fields, "minimum", { kind: "Choice" })).toBeNull();
    expect(field(fields, "options", { kind: "Choice" })).toMatchObject({ type: "textarea", required: true });
    const columns: EntityListColumn<Rate>[] = PayRules({ month, records: { payTypes:[{id:"l",name:"Manual",basis:"Ledger",active:true}], employees, types, rates: [], adjustments: [], shifts: [] } }).props.columns;
    expect(field(columns, "target", {})?.name).toBe("type_id");
    expect(field(columns, "target", { scope: "Employee" })?.name).toBe("worker_id");
    expect(field(columns, "base", { pay_type_id: "l" })).toBeNull();
  });

  it("restricts activities by employee and preserves historical measurement definitions and overnight times", () => {
    const shift: Shift = {
      id: "s", worker_id: "e", day: "2026-02-02", type_id: "t", activity_id: "a", task: "",
      start_min: 1380, duration: 120, unpaid: 0, wage: null, note: null, template_id: "form",
      field_snapshot: [{ id: "qty", name: "Rooms", kind: "Integer", unit: "", minimum: 0, maximum: 60, required: true, options: [] }],
      measurements: { qty: 45 },
    };
    const columns = workColumns(catalog, [{ ...employees[0], active: true }], [shift], month);
    expect(field(columns, "day", {})?.max).toBe("2026-02-28");
    expect(field(columns, "activity_id", { worker_id: "e" })?.options).toEqual([{ value: "a", label: "Clean" }]);
    expect(field(columns, "qty", {})).toBeNull();
    expect(field(columns, "qty", { worker_id: "e", activity_id: "a" })).toMatchObject({ max: 30, required: true });
    expect(field(columns, "qty", {}, shift)).toMatchObject({ max: 60, value: "45" });
    expect(field(columns, "end", {}, shift)?.value).toBe("01:00");
    expect(field(columns, "end", {}, shift)?.hint).toContain("same date");
    expect(field(columns, "hours", {}, shift)?.output).toBe("—");
    const midnight = {...shift, duration:60};
    expect(field(columns,"end",{},midnight)?.value).toBe("24:00");
    const markup=render(columns,midnight);
    expect(markup).toContain("End of day (24:00)");
    expect(markup).toContain('value="24:00"');
    expect(markup.match(/name="end"/g)).toHaveLength(1);
    expect(field(columns,"hours",{start:"20:00",end:"24:00"})?.output).toBe("4");
    expect(field(columns,"hours",{start:"08:38",end:"05:30",unpaid:"1"})?.output).toBe("—");
    expect(field(columns,"hours",{start:"08:38",end:"17:30",unpaid:"1"})?.output).toBe("8.85");
    expect(render(columns, shift)).toContain('name="field_signature"');
  });
});

it("orders the chosen template and excludes unrelated measurements from the draft", () => {
  const configured: Catalog = {
    ...catalog,
    fields: [...catalog.fields, { ...catalog.fields[0], id: "machine", name: "Machine", kind: "Text" },
      { ...catalog.fields[0], id: "unused" }],
    "template-fields": [...catalog["template-fields"], {
      id: "first", template_id: "form", field_id: "machine", required: true, editable: false, position: 0,
    }],
  };
  const columns = workColumns(configured, [{ ...employees[0], active: true }], [], month);
  const changes = { worker_id: "e", activity_id: "a" };
  const keys = draftColumns(columns, { changes }).map(column => column.key);
  expect(keys.indexOf("machine")).toBeGreaterThan(0);
  expect(keys.indexOf("qty")).toBe(keys.indexOf("machine") + 1);
  expect(keys).not.toContain("unused");
  expect(field(columns, "machine", changes)).toMatchObject({ required: true, locked: false });
  expect(field(basicDataColumns("template-fields", catalog, types), "mode", {})).toMatchObject({ value: "Manual" });
});

it("shows current fields and live calculated outputs on insert and on old empty shifts", () => {
  const configured = { ...catalog,
    fields: [...catalog.fields, { ...catalog.fields[0], id: "twice", name: "Double" }],
    "template-fields": [...catalog["template-fields"], { ...catalog["template-fields"][0],
      id: "calc", field_id: "twice", formula: "@qty 2 *", position: 2 }],
  };
  const shift: Shift = { id: "s", worker_id: "e", day: "2026-02-01", type_id: "t", activity_id: "a",
    task: "", start_min: 480, duration: 120, unpaid: 0, wage: null, note: null, template_id: "form",
    field_snapshot: [], measurements: {} };
  const columns = workColumns(configured, [{ ...employees[0], active: true }], [shift], month);
  for (const row of [undefined, shift]) {
    const changes = row ? { qty: "6" } : { worker_id: "e", activity_id: "a", qty: "6" };
    const keys = draftColumns(columns, { row, changes }).map(column => column.key);
    expect(keys.slice(2, 5)).toEqual(["activity_id", "qty", "twice"]);
    expect(field(columns, "qty", changes, row)).toMatchObject({ track: true, locked: false });
    expect(field(columns, "twice", changes, row)).toMatchObject({ output: "12" });
  }
});

it("restricts formulas to their own template and protects dependencies from removal", async () => {
  const { templateLink } = await import("@/lib/modules/workforce/basic-data/template-formulas");
  const config = { ...catalog, fields: [...catalog.fields, { ...catalog.fields[0], id: "result", name: "Result" }] };
  const form = new FormData();
  for (const [key, value] of Object.entries({ template_id: "form", field_id: "result", mode: "Calculated",
    position: "2", formula: "[Rooms] * 2" })) form.set(key, value);
  const result = templateLink(config, null, form)!;
  expect(result.formula).toBe("@qty 2 *");
  form.set("template_id", "another");
  expect(() => templateLink(config, null, form)).toThrow(/numeric field/);
  const linked = { ...config, "template-fields": [...catalog["template-fields"], { ...result, id: "derived" }] };
  expect(() => templateLink(linked, "link", null)).toThrow(/referenced/);
  form.set("template_id", "form");
  form.set("field_id", "qty");
  form.set("formula", "[Result]");
  form.set("position", "3");
  expect(() => templateLink(linked, "link", form)).toThrow(/before/);
});

it("offers only active assignments for the selected group or worker, switching dates and people", () => {
  const payOptions = {
    today: "2026-02-01",
    payTypes: [
      {id:"d",name:"Daily",basis:"Daily" as const,active:true},
      {id:"h",name:"Hourly",basis:"Hourly" as const,active:true},
      {id:"x",name:"Inactive",basis:"Ledger" as const,active:false},
    ],
    assignments: [
      {worker_id:null,type_id:"t",pay_type_id:"h",day:"2026-01-01"},
      {worker_id:null,type_id:"t",pay_type_id:"x",day:"2026-01-01"},
      {worker_id:"e",type_id:null,pay_type_id:"d",day:"2026-02-03"},
      {worker_id:null,type_id:"other",pay_type_id:"d",day:"2026-01-01"},
    ],
  };
  const columns:EntityListColumn<Employee>[] = Employees({employees,types,month,catalog,payOptions}).props.columns;
  const current={...employees[0],pay_type_id:"h"};
  expect(field(columns,"pay_type_id",{},current)?.choices?.map(c=>c.value)).toEqual(["","h"]);
  expect(field(columns,"pay_type_id",{type_id:"other"},current)?.choices?.map(c=>c.value)).toEqual(["","d"]);
  expect(field(columns,"pay_type_id",{type_id:"other"},current)?.value).toBe("");
  const paid=[current,{...current,id:"b"}];
  const editor=workColumns(catalog,paid,[],month,payOptions);
  const options=(worker_id:string,day:string)=>field(editor,"pay_type_id",{worker_id,day})?.choices?.map(c=>c.value);
  expect(options("e","2026-02-02")).toEqual(["","h"]);
  expect(options("e","2026-02-03")).toEqual(["","d","h"]);
  expect(options("b","2026-02-03")).toEqual(["","h"]);
  const edit=Employees({employees,types,month,catalog,payOptions:{...payOptions,today:"2026-02-03"}}).props.columns;
  expect(field<Employee>(edit,"pay_type_id",{},current)?.choices?.map(c=>c.value)).toEqual(["","d","h"]);
});
