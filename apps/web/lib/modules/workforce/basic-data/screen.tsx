"use client";

import Link from "next/link";
import { useState } from "react";
import { EntityListTabs, type EntityListColumn } from "@/components/entity-list";
import type { Draft } from "@/components/inline-field";
import { fieldKinds, isNumericField } from "@/lib/framework/dynamic-forms/model";
import { choice, reference, WorkforceList } from "@/lib/shared/workforce/lists";
import {
  definitions, operations, type Catalog, type CatalogKind, type Indicator, type ReportingField,
} from "@/lib/shared/workforce/catalog";
import type { EmployeeType } from "@/lib/shared/workforce/model";
import { displayFormula } from "@/lib/framework/dynamic-forms/formula";
import { entryMode } from "./template-formulas";
import { saveBasicData } from "./actions";

type Row = Catalog[CatalogKind][number];
type Column = EntityListColumn<Row>;

function numeric({ row, changes }: Draft<Row>) {
  const kind = changes.kind ?? (row && "kind" in row ? row.kind : "Decimal");
  return isNumericField(kind);
}

export function basicDataColumns(kind: CatalogKind, catalog: Catalog, types: EmployeeType[]): Column[] {
  const lookup = reference<Row>;
  const name: Column = {
    key: "name", label: "Name", accessor: row => "name" in row ? row.name : "",
    minWidth: 240, input: { required: true, maxLength: 100 },
  };
  const active: Column = {
    key: "active", label: "Active", boolean: true, minWidth: 112,
    accessor: row => "active" in row && row.active,
    input: ({ row }) => ({ type: "checkbox", value: row && "active" in row ? row.active : true }),
  };
  const template = (required = false) => lookup("template_id", "Reporting template", "workforce.templates",
    catalog.templates, row => "template_id" in row ? row.template_id : null, { required });
  const activity = (required = false) => lookup("activity_id", "Activity", "workforce.activities",
    catalog.activities, row => "activity_id" in row ? row.activity_id : null, { required });

  switch (kind) {
    case "templates":
    case "performance-templates": {
      const page = kind === "templates" ? "templates" : "indicators";
      return [{ ...name, render: row => "name" in row
        ? <Link className="underline" href={`/dashboard/basic-data/${page}?template=${row.id}`}>{row.name}</Link>
        : null }, active];
    }
    case "template-fields":
      return [
        template(true),
        lookup("field_id", "Reporting field", "workforce.fields", catalog.fields,
          row => "field_id" in row ? row.field_id : null, { required: true }),
        { key: "required", label: "Required", boolean: true, accessor: row => "required" in row && row.required,
          input: { type: "checkbox" } },
        choice<Row>("mode", "Entry mode", ["Manual", "Write once", "Calculated"],
          row => "editable" in row ? entryMode(row) : "Manual", "Manual"),
        { key: "formula", label: "Formula", minWidth: 350,
          accessor: row => "formula" in row && row.formula ? displayFormula(row.formula, catalog.fields) : "",
          input: ({ row, changes }) => (changes.mode ?? (row && "editable" in row && entryMode(row))) === "Calculated"
            ? { required: true, maxLength: 1000, placeholder: "[Units produced] - [Rejected units]" } : null },
        { key: "position", label: "Display order", accessor: row => "position" in row ? row.position : 0,
          searchInput: "number", input: ({ row }) => ({ type: "number", min: 0, max: 9999, step: 1, value: row ? undefined : 1 }) },
      ];
    case "activities":
      return [name, template(), active];
    case "type-activities":
      return [
        lookup("type_id", "Employee type", "workforce.types", types, row => "type_id" in row ? row.type_id : null, { required: true }),
        activity(true), template(), active,
      ];
    case "fields": {
      const field = (row: Row) => row as ReportingField;
      const limit = (key: "minimum" | "maximum", label: string): Column => ({
        key, label, accessor: row => field(row)[key], searchInput: "number",
        input: draft => {
          if (!numeric(draft)) return null;
          const percentage = (draft.changes.kind ?? (draft.row && field(draft.row).kind)) === "Percentage";
          const bounds = percentage ? { min: 0, max: 100, value: draft.row ? field(draft.row)[key] ?? undefined : key === "minimum" ? 0 : 100 } : {};
          return { type: "number", step: "any", ...bounds, resetKey: String(percentage) };
        },
      });
      return [
        name,
        choice<Row>("kind", "Data type", fieldKinds, row => field(row).kind, "Decimal", true, {
          Decimal: "Number (decimal)", Integer: "Integer (whole number)", Boolean: "Boolean (yes/no)",
        }),
        { ...lookup("unit_id", "Unit", "workforce.units", catalog.units, row => field(row).unit_id,
          draft => (draft.changes.kind ?? (draft.row && field(draft.row).kind)) === "Percentage"
            ? { locked: true, value: "%" }
            : numeric(draft) ? { locked: !!draft.row } : null),
          accessor: row => field(row).kind === "Percentage" ? "%" : catalog.units.find(unit => unit.id === field(row).unit_id)?.name ?? "" },
        limit("minimum", "Minimum"), limit("maximum", "Maximum"),
        { key: "options", label: "Choices (one per line)", minWidth: 240, accessor: row => field(row).options.join(", "),
          input: ({ row, changes }) => (changes.kind ?? (row && field(row).kind)) === "Choice"
            ? { type: "textarea", required: true, placeholder: "One choice per line", value: row ? field(row).options.join("\n") : "" }
            : null },
        active,
      ];
    }
    case "indicators": {
      const indicator = (row: Row) => row as Indicator;
      const measurement = (key: "field_id" | "second_field_id", label: string) =>
        lookup(key, label, "workforce.fields", catalog.fields, row => indicator(row)[key], ({ row, changes }) => {
          const operation = changes.operation ?? (row ? indicator(row).operation : "Sum");
          const second = key === "second_field_id";
          if (["Hours", "Days", "Count"].includes(operation) ||
            (second && !["Ratio", "ProductSum", "WeightedAverage"].includes(operation))) return null;
          const options = catalog.fields.filter(f => f.active &&
            (operation === "PassRate" ? f.kind === "Boolean" : isNumericField(f.kind)))
            .map(f => ({ value: f.id, label: f.name }));
          const previous = row ? indicator(row)[key] : null;
          return {
            options, required: true, resetKey: operation,
            value: previous && (!changes.operation || options.some(o => o.value === previous)) ? previous : "",
            placeholder: second && operation === "Ratio" ? "Denominator" :
              second && operation === "WeightedAverage" ? "Weight" : "Select field",
          };
        });
      return [
        name,
        lookup("template_id", "Performance template", "workforce.performance-templates",
          catalog["performance-templates"], row => indicator(row).template_id, { required: true }),
        activity(),
        choice<Row>("operation", "Calculation", operations, row => indicator(row).operation, "Sum"),
        measurement("field_id", "Measurement"), measurement("second_field_id", "Second field"),
        { key: "factor", label: "Scale factor", accessor: row => indicator(row).factor, searchInput: "number",
          input: ({ row }) => ({ type: "number", step: "any", min: 0.000001, max: 1000000, required: true, value: row ? undefined : 1 }) },
        choice<Row>("direction", "Rank direction", ["Higher", "Lower", "None"], row => indicator(row).direction, "Higher"),
        { key: "unit", label: "Result unit", accessor: row => indicator(row).unit, input: { maxLength: 40 } },
        active,
      ];
    }
    default: return [name, active];
  }
}

export function WorkReportingTemplates({ catalog, templateId }: { catalog: Catalog; templateId?: string }) {
  const [templates, setTemplates] = useState(catalog.templates);
  const [details, setDetails] = useState(catalog["template-fields"]);
  const [current, select] = useState(templateId);
  const selected = templates.find(t => t.id === current) ?? templates.find(t => t.active) ?? templates[0];
  return (
    <EntityListTabs label="Work Reporting Templates" defaultTab={templates.length ? "fields" : "templates"} tabs={[
      {
        id: "fields", label: "Reporting fields",
        content: <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-3 font-semibold">Template name
              <select className="rounded-lg border bg-[var(--md-surface)] px-3 py-2" value={selected?.id ?? ""}
                disabled={!templates.length} onChange={event => select(event.target.value)}>
                {!templates.length && <option value="">Create a template first</option>}
                {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {selected && <span>{selected.active ? "Active" : "Inactive"}</span>}
          </div>
          <BasicDataScreen kind="template-fields" catalog={{ ...catalog, templates, "template-fields": details }} onDetails={setDetails}
            templateId={selected?.id} types={[]} integrated />
        </div>,
      },
      {
        id: "templates", label: "Manage templates",
        content: <WorkforceList kind="templates" title={definitions.templates} rows={catalog.templates}
          columns={basicDataColumns("templates", catalog, [])} label={row => row.name}
          onRowsChange={setTemplates} save={(id, data) => saveBasicData("templates", id, data)} />,
      },
    ]} />
  );
}

export function BasicDataScreen({ kind, catalog, types, templateId, integrated = false, onDetails }: { onDetails?: (rows: Catalog["template-fields"]) => void; integrated?: boolean; templateId?: string; kind: CatalogKind; catalog: Catalog; types: EmployeeType[] }) {
  const parent = kind === "template-fields" ? "templates" : kind === "indicators" ? "performance-templates" : null;
  const selected = parent && catalog[parent].find(item => item.id === templateId);
  const needsTemplate = integrated && !selected;
  const columns = basicDataColumns(kind, catalog, types);
  if (selected) {
    const template = columns.find(column => column.key === "template_id");
    if (integrated && template) {
      columns.splice(columns.indexOf(template), 1);
      const links = catalog["template-fields"].filter(link => link.template_id === selected.id);
      const next = links.reduce((max, link) => Math.max(max, link.position), 0) + 1;
      const order = columns.find(column => column.key === "position");
      if (order) order.input = ({ row }) => ({ type: "number", min: 0, max: 9999, step: 1,
        value: row ? undefined : Math.min(9999, next) });
    } else if (template) template.input = { locked: true, value: selected.name };
  }
  const label = (row: Row) => {
    if ("name" in row) return row.name;
    if ("field_id" in row) return catalog.fields.find(f => f.id === row.field_id)?.name ?? "Template field";
    const type = types.find(type => type.id === row.type_id)?.name;
    const activity = catalog.activities.find(a => a.id === row.activity_id)?.name;
    return [type, activity].filter(Boolean).join(" · ");
  };
  return (
    <div className="space-y-3">
      {kind === "performance-templates" && <Link className="underline" href="/dashboard/basic-data/indicators">Configure indicators</Link>}
      {kind === "type-activities" && <p>Assign activities to each employee type. Leave the template blank to use the activity’s default.</p>}
      {selected && !integrated && <p>{selected.name} · <Link className="underline" href={`/dashboard/basic-data/${kind}`}>Show all templates</Link></p>}
      {kind === "template-fields" && <p>Write once locks the first saved value. Calculated fields use numeric fields on this template, e.g. <code>[Latex weight] * [DRC] / 100</code>. Place calculated inputs before their results.</p>}
      <WorkforceList key={selected?.id ?? kind} kind={kind} title={integrated ? "Reporting fields" : definitions[kind]}
        onRowsChange={onDetails ? rows => onDetails(rows as Catalog["template-fields"]) : undefined}
        canCreate={!needsTemplate}
        emptyMessage={needsTemplate ? "Create a template in Manage templates, then add its fields here." : undefined}
        rows={catalog[kind]} label={label}
        columns={columns}
        includeRow={selected ? row => "template_id" in row && row.template_id === selected.id : undefined}
        save={(id, data) => {
          if (selected && data) data.set("template_id", selected.id);
          return saveBasicData(kind, id, data);
        }} />
    </div>
  );
}
