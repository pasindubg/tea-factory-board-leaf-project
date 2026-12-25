"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import type { SupplierTierAssignmentListRow } from "@/lib/list-resources";
import { assignTier } from "@/lib/modules/leaf-handling/payments/actions";

export type TierAssignmentRow = SupplierTierAssignmentListRow;
export type TierSupplierOption = { id: string; name: string; area: string | null };
export type TierOption = { id: string; name: string };

function definition(suppliers: TierSupplierOption[], tiers: TierOption[]) {
  const columns: EntityListColumn<TierAssignmentRow>[] = [
    { key: "supplierName", minWidth: 220, input: { name: "supplier_id", required: true,
      options: suppliers.map(s => ({ value: s.id, label: s.name, description: s.area ?? undefined })),
    }, label: "Customer", accessor: (row) => row.supplierName, sortable: true, filter: "text", render: (row) => <span className="font-medium">{row.supplierName}</span> },
    { key: "area", label: "Area", accessor: (row) => row.area ?? null, sortable: true, filter: "select", cellClassName: "text-stone-500 dark:text-stone-400", render: (row) => row.area ?? "—" },
    { key: "tierName", input: { name: "tier_id", required: true,
      options: tiers.map(tier => ({ value: tier.id, label: tier.name })),
    }, label: "Current tier", accessor: (row) => row.tierName ?? "Standard (none)", sortable: true, filter: "select", render: (row) => row.tierName ?? <span className="text-stone-400 dark:text-stone-500">Standard (none)</span> },
    { key: "effectiveFrom", minWidth: 185, input: () => ({ name: "effective_from", type: "date", required: true, value: today() }), label: "Since", accessor: (row) => row.effectiveFrom ?? null, sortable: true, searchInput: "date", cellClassName: "text-stone-500 dark:text-stone-400", render: (row) => row.effectiveFrom ?? "—" },
    { key: "source", label: "Source", accessor: (row) => row.source ?? null, sortable: true, filter: "select", cellClassName: "text-stone-500 dark:text-stone-400", render: (row) => row.source ?? "—" },
    { key: "note", label: "Note", createOnly: true, input: {} },
  ];
  return {
    columns,
    selectionMode: "single",
    add: true,
    edit: false,
    delete: false,
  } satisfies ListDefinition<TierAssignmentRow>;
}

const today = () => new Date().toISOString().slice(0, 10);

export function TierAssignmentsTable({
  rows: initialRows,
  suppliers,
  tiers,
  canManage,
}: {
  rows: TierAssignmentRow[];
  suppliers: TierSupplierOption[];
  tiers: TierOption[];
  canManage: boolean;
}) {
  const canAssign = canManage && suppliers.length > 0 && tiers.length > 0;
  const createReason = !canManage
    ? "Only owners and managers can assign quality tiers."
    : suppliers.length === 0
      ? "There are no active customers to assign."
      : tiers.length === 0
        ? "Add an active quality tier in Payment settings first."
      : "Finish the current tier assignment first.";

  return (
    <EntityList
      resource={{ key: "payments.tier-assignments" }}
      initialRows={initialRows}
      definition={definition(suppliers, tiers)}
      getId={(row) => row.id}
      rowLabel={(row) => row.supplierName}
      title="Customer quality tiers"
      description="Current effective-dated tier for every active customer. A new assignment closes the previous assignment automatically."
      emptyMessage="No active customers."
      canCreate={canAssign}
      create={{
        action: assignTier,
        label: "Assign tier",
        inline: true,
        disabledReason: createReason,
      }}
    />
  );
}
