"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { createAuctionWarehouse, updateAuctionWarehouse } from "@/lib/modules/auction/actions";

export type WarehouseTableRow = { id: string; name: string; active: boolean };

const COLUMNS: EntityListColumn<WarehouseTableRow>[] = [
  {
    key: "name",
    label: "Warehouse",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    input: { required: true },
  },
  {
    key: "active",
    label: "State",
    accessor: (row) => row.active ? "Active" : "Inactive",
    sortable: true,
    filter: "select",
    filterOptions: [{ value: "Active", label: "Active" }, { value: "Inactive", label: "Inactive" }],
    render: (row) => <StateBadge active={row.active} />,
    input: ({ row }) => row ? { type: "checkbox", value: row.active, label: "Active" } : null,
  },
];

const LIST: ListDefinition<WarehouseTableRow> = {
  columns: COLUMNS,
  selectionMode: "single",
  add: true,
  edit: true,
  delete: false,
};

export function WarehousesTable({ rows, isOwner }: { rows: WarehouseTableRow[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "auction.warehouses" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Warehouses"
      emptyMessage="No warehouses yet."
      canCreate={isOwner}
      create={{
        action: createAuctionWarehouse,
        label: "New warehouse",
        inline: true,
        disabledReason: isOwner ? "Finish the current warehouse change first." : "Only the owner can add warehouses.",
      }}
      edit={{
        canEdit: isOwner,
        saveLabel: "Save changes",
        action: (row, formData) => updateAuctionWarehouse(row.id, formData),
      }}
    />
  );
}

function StateBadge({ active }: { active: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400"}`}>
      {active ? "Active" : "Inactive"}
    </span>
  );
}
