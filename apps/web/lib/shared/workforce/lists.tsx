"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import { enumFilterOptions } from "@/components/list-controls";
import type { InlineField } from "@/components/inline-field";
import type { ListResourceRequest, ListResourceRow } from "@/lib/list-resources";
import type { LovSourceKey } from "@/lib/framework/lists/list-lov";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import type { CatalogKind } from "./catalog";
import type { Kind } from "./model";

export const decimal = (value: number) => Number(value.toFixed(2));
type ListKind = Kind | CatalogKind;
type WorkforceKey<K extends ListKind> = `workforce.${K}`;
type Row<K extends ListKind> = ListResourceRow<WorkforceKey<K>>;
type Column<Row> = EntityListColumn<Row>;

export function activeColumn<Row extends { active?: boolean }>(): Column<Row> {
  return {
    key: "active", label: "Active", boolean: true, minWidth: 112,
    accessor: row => row.active, input: ({ row }) => ({ type: "checkbox", value: row?.active ?? true }),
  };
}

export function reference<Row>(
  key: string, label: string, source: LovSourceKey, records: readonly { id: string; name: string }[],
  id: (row: Row) => string | null | undefined, input: InlineField<Row> = {},
): Column<Row> {
  const names = new Map(records.map(record => [record.id, record.name]));
  return {
    key, label, minWidth: 205, lovSource: source, lovValue: id, lovEdit: true,
    accessor: row => names.get(id(row) ?? "") ?? "", input,
  };
}

export function choice<Row>(
  key: string, label: string, values: readonly string[], accessor: (row: Row) => string,
  initial: string, lockOnEdit = false, labels: Record<string, string> = {},
): Column<Row> {
  const choices = enumFilterOptions(values).map(({ value }) => ({ value, label: labels[value] ?? value }));
  return {
    key, label, accessor, filter: "select", filterOptions: choices, minWidth: 180,
    input: ({ row }) => ({
      choices, value: row ? accessor(row) : initial, track: true, locked: lockOnEdit && !!row,
    }),
  };
}

export function WorkforceList<K extends ListKind>({ kind, month, title, rows, columns, label, save, onRowsChange, includeRow, canCreate = true, emptyMessage }: {
  canCreate?: boolean; emptyMessage?: string;
  kind: K; title?: string; rows: Row<K>[]; columns: Column<Row<K>>[];
  label: (row: Row<K>) => string;
  save: (id: string | null, data: FormData | null) => Promise<ListMutationResult>;
  includeRow?: (row: Row<K>) => boolean;
  onRowsChange?: (rows: Row<K>[]) => void;
} & (K extends Kind ? { month: string } : { month?: never })) {
  const resource = {
    key: `workforce.${kind}`, params: month ? { month } : {},
  } as ListResourceRequest<WorkforceKey<K>>;
  return (
    <EntityList<WorkforceKey<K>> resource={resource} title={title}
      listControls={{ includeRow }} initialRows={rows} getId={row => row.id} rowLabel={label}
      definition={{
        columns: columns.map(column => ({ sortable: true, ...column })),
        add: true, edit: true, delete: true, selectionMode: "multi",
      }}
      canCreate={canCreate} canDelete emptyMessage={emptyMessage ?? "Use New to add a record."} onRowsChange={onRowsChange}
      create={{ inline: true, disabledReason: canCreate ? undefined : emptyMessage, action: data => save(null, data) }}
      edit={{ action: (row, data) => save(row.id, data) }}
      deleteAction={{
        disabled: selected => selected.length !== 1, disabledReason: () => "Select one record.",
        action: ids => save(ids[0], null),
      }}
    />
  );
}

type Cell = string | number | null | undefined;
type ReportRow = { id: string } & Record<string, Cell>;

export function Report({ scope, columns, rows }: {
  scope: string; columns: Record<string, string>; rows: ReportRow[];
}) {
  return (
    <EntityList<ReportRow> scope={`workforce.${scope}`} initialRows={rows}
      getId={row => row.id} rowLabel={row => String(row.name ?? row.id)}
      definition={{ columns: Object.entries(columns).map(([key, label]) => ({
        key, label, sortable: true, accessor: row => row[key],
      })) }}
      emptyMessage="No entries for the selected month."
    />
  );
}
