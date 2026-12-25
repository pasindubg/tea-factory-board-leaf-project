"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import type { DriverListRow } from "@/lib/list-resources";
import { createDriver, setSelectedDriversActive, updateDriver } from "./actions";

export type DriverRow = DriverListRow;

const COLUMNS: EntityListColumn<DriverRow>[] = [
  {
    input: ({ row }) => ({ required: !row, placeholder: "Select driver account" }),
    key: "userId", label: "User ID", accessor: (row) => row.userLabel ?? "Unlinked",
    sortable: true, filter: "text", lovSource: "users.driver-accounts", lovEdit: true,
    lovName: "user_id", lovValue: (row) => row.userId ?? "",
  },
  {
    key: "name",
    label: "Name",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    lov: false,
    cellClassName: "font-medium",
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
    key: "licenceNo",
    label: "Licence no",
    accessor: (row) => row.licenceNo ?? null,
    sortable: true,
    filter: "text",
    lov: false,
    render: (row) => row.licenceNo ?? "—",
    input: { name: "licence_no", label: "Licence number" },
  },
  {
    key: "active",
    label: "Status",
    accessor: (row) => (row.active ? "active" : "inactive"),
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
} satisfies ListDefinition<DriverRow>;

export function DriversTable({ rows }: { rows: DriverRow[] }) {
  return (
    <EntityList
      resource={{ key: "leaf.drivers" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Drivers"
      description="Link an existing Driver user, then assign that driver to collection lines."
      emptyMessage="No drivers yet. Use New driver to add the first one."
      create={{
        action: createDriver,
        label: "New driver",
        disabledReason: "Finish the current driver change first.",
        inline: true,
      }}
      createPlacement="toolbar"
      edit={{ action: (row, formData) => updateDriver(row.id, formData) }}
      commands={[
        {
          id: "deactivate",
          label: "Deactivate",
          pendingLabel: "Deactivating…",
          status: true,
          disabled: ({ selectedRows }) => selectedRows.length === 0 || !selectedRows.some((row) => row.active),
          run: ({ selectedRows }) => setDriversActive(selectedRows, false),
        },
        {
          id: "activate",
          label: "Reactivate",
          pendingLabel: "Reactivating…",
          status: true,
          disabled: ({ selectedRows }) => selectedRows.length === 0 || !selectedRows.some((row) => !row.active),
          run: ({ selectedRows }) => setDriversActive(selectedRows, true),
        },
      ]}
    />
  );
}

function setDriversActive(rows: DriverRow[], active: boolean) {
  const formData = new FormData();
  rows.forEach((row) => formData.append("selected_ids", row.id));
  return setSelectedDriversActive(active, formData);
}

function StatusBadge({ active }: { active: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-400" : "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"}`}>
      {active ? "active" : "inactive"}
    </span>
  );
}
