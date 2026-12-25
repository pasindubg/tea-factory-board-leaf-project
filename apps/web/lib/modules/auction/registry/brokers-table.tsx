"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { createBroker, deleteBroker, updateBroker } from "@/lib/modules/auction/actions";

export type BrokerRow = { id: string; name: string; vat_no: string | null; address: string | null };

const COLUMNS: EntityListColumn<BrokerRow>[] = [
  {
    key: "name",
    label: "Name",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    cellClassName: "font-medium",
    input: { required: true },
  },
  {
    key: "vat_no",
    label: "VAT no.",
    accessor: (row) => row.vat_no ?? null,
    sortable: true,
    filter: "text",
    render: (row) => row.vat_no ?? "—",
    input: {},
  },
  {
    key: "address",
    label: "Address",
    accessor: (row) => row.address ?? null,
    sortable: true,
    filter: "text",
    render: (row) => row.address ?? "—",
    input: {},
  },
];

const LIST: ListDefinition<BrokerRow> = {
  columns: COLUMNS,
  selectionMode: "single",
  add: true,
  edit: true,
  delete: true,
};

export function BrokersTable({ rows, isOwner }: { rows: BrokerRow[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "auction.brokers" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Brokers"
      emptyMessage="No brokers yet."
      canCreate={isOwner}
      create={{
        action: createBroker,
        label: "New broker",
        inline: true,
        disabledReason: isOwner ? "Finish the current broker change first." : "Only the owner can add brokers.",
      }}
      edit={{
        canEdit: isOwner,
        action: (row, formData) => updateBroker(row.id, formData),
      }}
      canDelete={isOwner}
      deleteAction={{
        action: async (ids) => deleteBroker(ids[0]),
        title: () => "Delete broker?",
        description: () => "This broker will be permanently removed. If another record uses it, deletion will be blocked with the dependent record type.",
      }}
    />
  );
}
