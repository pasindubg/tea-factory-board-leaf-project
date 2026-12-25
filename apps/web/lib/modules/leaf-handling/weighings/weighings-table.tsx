"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { createWeighing } from "./actions";
import { formatDateTime } from "@/lib/dates";

export type WeighingRow = {
  id: string;
  collectedAt: string;
  supplierName: string;
  collectorName: string;
  weightKg: number;
  notes: string | null;
};

type CreateOptions = {
  suppliers: { id: string; name: string; area: string | null }[];
  collectors: { id: string; name: string }[];
  tiers: { id: string; name: string }[];
  assignments: Map<string, string>;
  isCollector: boolean;
  ownCollectorName?: string;
  transportPerKg: number;
  waterPenaltyLabel: string | null;
  canCreate: boolean;
  disabledReason?: string;
};

function localDatetimeValue() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function definition(options: CreateOptions) {
  const transport: EntityListColumn<WeighingRow> = {
    key: "transport_applies", label: "Deduct transport", createOnly: true, minWidth: 210,
    input: ({ changes }) => {
      const cost = options.transportPerKg * Number(changes.weightKg);
      return { type: "checkbox", checkedValue: "1", value: true,
        hint: `LKR ${options.transportPerKg}/kg${cost > 0 ? " = LKR " + cost.toFixed(2) : ""}` };
    },
  };
  const water: EntityListColumn<WeighingRow> = {
    key: "water_penalty", label: "Wet leaf penalty", createOnly: true, minWidth: 190,
    input: { type: "checkbox", checkedValue: "1", hint: options.waterPenaltyLabel ?? undefined },
  };
  const tier: EntityListColumn<WeighingRow> = {
    key: "tier_id", label: "Quality tier", createOnly: true, minWidth: 245,
    input: ({ changes }) => ({
      resetKey: changes.supplierName ?? "", value: options.assignments.get(changes.supplierName ?? "") ?? "",
      choices: [{ value: "", label: "Standard (no tier)" }, ...options.tiers.map(t => ({ value: t.id, label: t.name }))],
      hint: "Changes update the customer’s tier from today.",
    }),
  };
  const columns: EntityListColumn<WeighingRow>[] = [
    { key: "collectedAt", minWidth: 245, input: () => ({ type: "datetime-local", name: "collected_at", value: localDatetimeValue() }), label: "Time", accessor: (row) => row.collectedAt, sortable: true, render: (row) => formatDateTime(row.collectedAt) },
    { key: "supplierName", minWidth: 225, input: { name: "supplier_id", required: true, track: true,
      options: options.suppliers.map(s => ({ value: s.id, label: s.name, description: s.area ?? undefined })),
    }, label: "Customer", accessor: (row) => row.supplierName, sortable: true, filter: "select", render: (row) => <span className="font-medium">{row.supplierName}</span> },
    { key: "collectorName", minWidth: 210, input: options.isCollector
      ? { locked: true, value: options.ownCollectorName }
      : { name: "collector_id", required: true, options: options.collectors.map(c => ({ value: c.id, label: c.name })) }, label: "Collector", accessor: (row) => row.collectorName, sortable: true, filter: "select" },
    { key: "weightKg", input: { type: "number", name: "weight_kg", min: 0.01, step: 0.01, required: true, track: true }, label: "Weight (kg)", accessor: (row) => row.weightKg, sortable: true, searchInput: "number", cellClassName: "text-right tabular-nums", render: (row) => row.weightKg.toFixed(2) },
    { key: "notes", input: {}, label: "Notes", accessor: (row) => row.notes ?? null, sortable: true, filter: "text", lov: false, cellClassName: "text-stone-500 dark:text-stone-400", render: (row) => row.notes ?? "" },
    ...(options.transportPerKg > 0 ? [transport] : []),
    ...(options.waterPenaltyLabel ? [water] : []),
    ...(options.tiers.length ? [tier] : []),
  ];
  return { columns, selectionMode: "single", add: true } satisfies ListDefinition<WeighingRow>;
}

export function WeighingsTable({
  rows: initialRows,
  resourceParams,
  createOptions,
}: {
  rows: WeighingRow[];
  resourceParams: { from?: string; to?: string; supplierId?: string; collectorId?: string };
  createOptions: CreateOptions;
}) {
  return (
    <EntityList
      resource={{ key: "leaf.weighings", params: resourceParams }}
      initialRows={initialRows}
      definition={definition(createOptions)}
      getId={(row) => row.id}
      rowLabel={(row) => `${row.supplierName} weighing`}
      title="Weighings"
      description="Leaf intake records for the selected period and filters."
      emptyMessage="No weighings found."
      canCreate={createOptions.canCreate}
      create={{
        action: createWeighing,
        label: "Record weighing",
        inline: true,
        disabledReason: createOptions.disabledReason ?? "Finish recording the current weighing first.",
      }}
      beforeTable={(rows) => <WeighingTotal rows={rows} />}
    />
  );
}

function WeighingTotal({ rows = [] }: { rows?: WeighingRow[] }) {
  const totalKg = rows.reduce((sum, row) => sum + row.weightKg, 0);
  return <span className="rounded-md bg-green-50 px-3 py-1.5 text-sm font-medium text-green-800 dark:bg-green-950 dark:text-green-400">Total: {totalKg.toFixed(2)} kg ({rows.length})</span>;
}
