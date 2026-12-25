"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { createAuctionGrade, deleteAuctionGrade, updateAuctionGrade } from "@/lib/modules/auction/actions";

export type GradeTableRow = {
  id: string;
  code: string;
  name: string;
  active: boolean;
  sortOrder: number;
  sampleWeight: number | null;
  defaultKgPerBag: number | null;
  aliases: string[];
};

const COLUMNS: EntityListColumn<GradeTableRow>[] = [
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
    input: {},
  },
  {
    key: "aliases",
    label: "Aliases",
    accessor: (row) => row.aliases.join(" "),
    filter: "text",
    render: (row) => <Aliases aliases={row.aliases} />,
    input: ({ row }) => ({ value: row?.aliases.join(", "), placeholder: "PEK, PEKOE" }),
  },
  {
    key: "sampleWeight",
    label: "Sample kg",
    accessor: (row) => row.sampleWeight ?? null,
    sortable: true,
    headerClassName: "text-right",
    cellClassName: "text-right tabular-nums",
    render: (row) => row.sampleWeight == null ? "—" : row.sampleWeight.toFixed(2),
    input: { name: "sample_weight", type: "number", min: 0, step: 0.01 },
  },
  {
    key: "defaultKgPerBag",
    label: "Min kg/bag",
    accessor: (row) => row.defaultKgPerBag ?? null,
    sortable: true,
    headerClassName: "text-right",
    cellClassName: "text-right tabular-nums",
    render: (row) => row.defaultKgPerBag == null ? "—" : row.defaultKgPerBag.toFixed(2),
    input: { name: "default_kg_per_bag", type: "number", min: 0, step: 0.01 },
  },
  {
    key: "sortOrder",
    label: "Sort",
    accessor: (row) => row.sortOrder,
    sortable: true,
    headerClassName: "text-right",
    cellClassName: "text-right tabular-nums",
    input: { name: "sort_order", type: "number", min: 0, step: 1 },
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

const LIST: ListDefinition<GradeTableRow> = {
  columns: COLUMNS,
  selectionMode: "multi",
  add: true,
  edit: true,
  delete: true,
};

export function GradesTable({ rows, isOwner }: { rows: GradeTableRow[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "auction.grades" }}
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.code}
      title="Tea grades"
      description="Factory grade set used when broker-invoice lots are entered."
      emptyMessage="No grades yet."
      canCreate={isOwner}
      create={{
        action: createAuctionGrade,
        label: "New grade",
        inline: true,
        disabledReason: isOwner ? "Finish the current grade change first." : "Only the factory owner can add grades.",
      }}
      edit={{
        canEdit: isOwner,
        action: (row, formData) => updateAuctionGrade(row.id, formData),
      }}
      canDelete={isOwner}
      deleteAction={{
        action: async (ids) => {
          for (const id of ids) {
            const result = await deleteAuctionGrade(id);
            if (!result.ok) return result;
          }
          return { ok: true, notice: `${ids.length} tea grade${ids.length === 1 ? "" : "s"} deleted.`, invalidate: [
            { kind: "exact", resource: { key: "auction.broker-grade-thresholds" } },
          ] };
        },
        title: (count) => `Delete ${count} grade${count === 1 ? "" : "s"}?`,
        description: (selectedRows) => `Delete ${selectedRows.map((row) => row.code).join(", ")}, their aliases, and their broker threshold settings? Historical lot grade text is retained.`,
      }}
    />
  );
}

function Aliases({ aliases }: { aliases: string[] }) {
  if (aliases.length === 0) return <span className="text-stone-400 dark:text-stone-500">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {aliases.map((alias) => (
        <span key={alias} className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">
          {alias}
        </span>
      ))}
    </div>
  );
}

function StateBadge({ active }: { active: boolean }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300" : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400"}`}>
      {active ? "Active" : "Inactive"}
    </span>
  );
}
