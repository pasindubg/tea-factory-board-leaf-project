"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import type { CollectorListRow } from "@/lib/list-resources";
import { createCollector, setSelectedCollectorsActive, updateCollector } from "./actions";

export type CollectorRow = CollectorListRow;

const COLUMNS: EntityListColumn<CollectorRow>[] = [
  {
    key: "name",
    label: "Name",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    lov: false,
    cellClassName: "font-medium",
    input: { name: "name", label: "Collector name", required: true },
  },
  {
    key: "area",
    label: "Area",
    accessor: (row) => row.area ?? null,
    sortable: true,
    filter: "select",
    render: (row) => row.area ?? "—",
    input: { name: "area", label: "Area" },
  },
  {
    key: "phone",
    label: "Phone",
    accessor: (row) => row.phone ?? null,
    sortable: true,
    filter: "text",
    lov: false,
    render: (row) => row.phone ?? "—",
    input: { name: "phone", label: "Phone" },
  },
  {
    key: "nicNumber",
    label: "NIC",
    accessor: (row) => row.nicNumber ?? null,
    sortable: true,
    filter: "text",
    lov: false,
    render: (row) => row.nicNumber ?? "—",
    input: { name: "nic_number", label: "NIC number" },
  },
  {
    key: "active",
    label: "Status",
    accessor: (row) => row.active ? "active" : "inactive",
    sortable: true,
    filter: "select",
    filterOptions: [{ value: "active", label: "active" }, { value: "inactive", label: "inactive" }],
    render: (row) => <StatusBadge active={row.active} />,
  },
];

const LIST = {
  columns: COLUMNS,
  selectionMode: "multi",
  add: true,
  edit: true,
  delete: false,
} satisfies ListDefinition<CollectorRow>;

export function CollectorsTable({ rows }: { rows: CollectorRow[] }) {
  return (
    <EntityList
      resource={{ key: "leaf.collectors" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Collectors"
      description="Factory collectors and the areas they serve."
      emptyMessage="No collectors yet. Use New collector to add the first one."
      create={{
        action: createCollector,
        label: "New collector",
        disabledReason: "Finish the current collector change first.",
        inline: true,
      }}
      createPlacement="toolbar"
      edit={{
        action: (row, formData) => updateCollector(row.id, formData),
      }}
      commands={[
        {
          id: "deactivate",
          label: "Deactivate",
          pendingLabel: "Deactivating…",
          status: true,
          disabled: ({ selectedRows }) => selectedRows.length === 0 || !selectedRows.some((row) => row.active),
          run: ({ selectedRows }) => setCollectorsActive(selectedRows, false),
        },
        {
          id: "activate",
          label: "Reactivate",
          pendingLabel: "Reactivating…",
          status: true,
          disabled: ({ selectedRows }) => selectedRows.length === 0 || !selectedRows.some((row) => !row.active),
          run: ({ selectedRows }) => setCollectorsActive(selectedRows, true),
        },
      ]}
    />
  );
}

function setCollectorsActive(rows: CollectorRow[], active: boolean) {
  const formData = new FormData();
  rows.forEach((row) => formData.append("selected_ids", row.id));
  return setSelectedCollectorsActive(active, formData);
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-400" : "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"}`}>
      {active ? "active" : "inactive"}
    </span>
  );
}
