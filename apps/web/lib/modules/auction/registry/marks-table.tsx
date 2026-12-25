"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { createMark, deleteMark, updateMark } from "@/lib/modules/auction/actions";

export type MarkRow = { id: string; code: string; name: string; address: string | null };

const COLUMNS: EntityListColumn<MarkRow>[] = [
  {
    key: "code",
    label: "Code",
    accessor: (row) => row.code,
    sortable: true,
    filter: "text",
    cellClassName: "font-medium",
    input: { required: true },
  },
  {
    key: "name",
    label: "Name",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    input: { required: true },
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

const LIST: ListDefinition<MarkRow> = {
  columns: COLUMNS,
  selectionMode: "single",
  add: true,
  edit: true,
  delete: true,
};

export function MarksTable({ rows, isOwner }: { rows: MarkRow[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "auction.marks" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.code}
      title="Marks"
      emptyMessage="No marks yet."
      canCreate={isOwner}
      create={{
        action: createMark,
        label: "New mark",
        inline: true,
        disabledReason: isOwner ? "Finish the current mark change first." : "Only the owner can add marks.",
      }}
      edit={{
        canEdit: isOwner,
        action: (row, formData) => updateMark(row.id, formData),
      }}
      canDelete={isOwner}
      deleteAction={{
        action: async (ids) => deleteMark(ids[0]),
        title: () => "Delete mark?",
        description: () => "This mark will be permanently removed. If another record uses it, deletion will be blocked with the dependent record type.",
      }}
    />
  );
}
