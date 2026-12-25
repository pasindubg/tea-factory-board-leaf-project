"use client";

import { lkr } from "@/lib/money";
import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { addAdjustment, deleteAdjustment } from "@/lib/modules/leaf-handling/payments/actions";

const KIND_LABELS: Record<string, string> = {
  advance: "Advance / loan",
  transport: "Transport",
  water_penalty: "Water penalty",
  other: "Other deduction",
  bonus: "One-off bonus",
};

export type AdjustmentRow = {
  id: string;
  occurredOn: string;
  supplierName: string;
  kind: string;
  label: string | null;
  amount: string | null;
  percent: string | null;
};

type SupplierOption = { id: string; name: string };

function definition(suppliers: SupplierOption[], waterDefault: string) {
  const columns: EntityListColumn<AdjustmentRow>[] = [
    { key: "occurredOn", minWidth: 185, input: () => ({ type: "date", name: "occurred_on", value: today(), required: true }), label: "Date", accessor: (row) => row.occurredOn, sortable: true, render: (row) => <span className="text-stone-500 dark:text-stone-400">{row.occurredOn}</span> },
    { key: "supplierName", minWidth: 220, input: { name: "supplier_id", required: true,
      options: suppliers.map(s => ({ value: s.id, label: s.name })),
    }, label: "Customer", accessor: (row) => row.supplierName, sortable: true, filter: "select", render: (row) => <span className="font-medium">{row.supplierName}</span> },
    { key: "kind", minWidth: 200, input: { required: true, value: "advance",
      choices: Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label })),
    }, label: "Kind", accessor: (row) => KIND_LABELS[row.kind] ?? row.kind, sortable: true, filter: "select" },
    { key: "label", input: {}, label: "Detail", accessor: (row) => row.label ?? null, sortable: true, filter: "text", render: (row) => <span className="text-stone-500 dark:text-stone-400">{row.label ?? "—"}</span> },
    { key: "mode", label: "Mode", createOnly: true, minWidth: 175, input: { value: "amount", choices: [
      { value: "amount", label: "Amount (LKR)" }, { value: "percent", label: "Percent (%)" },
    ] } },
    {
      key: "value",
      input: { type: "number", step: 0.01, min: 0.01, required: true, hint: `Default water penalty ${waterDefault}%` },
      label: "Value",
      accessor: (row) => (row.percent != null ? Number(row.percent) : Number(row.amount ?? 0)),
      sortable: true,
      cellClassName: "text-right tabular-nums",
      render: (row) => row.percent != null ? `${Number(row.percent).toFixed(2)}%` : lkr(row.amount),
    },
  ];
  return {
    columns,
    selectionMode: "multi",
    add: true,
    delete: true,
  } satisfies ListDefinition<AdjustmentRow>;
}

const today = () => new Date().toISOString().slice(0, 10);

export function AdjustmentsTable({
  rows,
  suppliers,
  waterDefault,
  canManage,
}: {
  rows: AdjustmentRow[];
  suppliers: SupplierOption[];
  waterDefault: string;
  canManage: boolean;
}) {
  return (
    <EntityList
      resource={{ key: "payments.adjustments" }}
      initialRows={rows}
      definition={definition(suppliers, waterDefault)}
      getId={(row) => row.id}
      rowLabel={(row) => `${row.supplierName} ${row.occurredOn}`}
      canCreate={canManage}
      emptyMessage="No advances or deductions recorded."
      create={{
        action: addAdjustment,
        label: "New adjustment",
        inline: true,
        disabledReason: canManage ? "Finish adding the current adjustment first." : "Only owners and managers can add adjustments.",
      }}
      canDelete={canManage}
      deleteAction={{
        action: async (ids) => {
          for (const id of ids) {
            const formData = new FormData();
            formData.set("id", id);
            const result = await deleteAdjustment(formData);
            if (!result.ok) return result;
          }
          return { ok: true, notice: `${ids.length} adjustment${ids.length === 1 ? "" : "s"} removed.` };
        },
        title: (count) => `Delete ${count} adjustment${count === 1 ? "" : "s"}?`,
        description: () => "Statements already generated will not change until they are regenerated.",
      }}
    />
  );
}
