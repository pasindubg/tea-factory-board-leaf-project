"use client";

import Link from "next/link";
import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { Draft, InlineField, InputSpec } from "@/components/inline-field";
import type { ListDefinition } from "@/components/list-controls";
import type { AuctionReprintOverviewListRow } from "@/lib/list-resources";
import { registerReprintEntry } from "@/lib/modules/auction/actions";
import { entrySourceChip, entrySourceOptions } from "@/lib/modules/auction/entry-source";
import { LOT_STATES } from "@/lib/modules/auction/lot-states";
import { formatFourDigitNo, formatSaleNo } from "@/lib/modules/auction/sale-number";
import { stateBucketOptions } from "@/lib/modules/auction/state-buckets";

export type ReprintOverviewRow = AuctionReprintOverviewListRow;

export type HistoricReprintCandidate = {
  id: string;
  label: string;
  existingSampleKg: number;
};

export type ReprintGradeOption = {
  code: string;
  name: string;
  sampleWeight: number | null;
  defaultKgPerBag: number | null;
};

const COLUMNS: EntityListColumn<ReprintOverviewRow>[] = [
  { key: "dispatchNo", label: "Dispatch invoice", accessor: (row) => row.dispatchNo ?? null, sortable: true, filter: "text", render: (row) => <Link href={`/dashboard/auction/${row.dispatchId}`} className="font-medium text-green-700 hover:underline dark:text-green-400">{row.dispatchNo ?? "—"}</Link> },
  // Where the chain STARTED. A re-print entered at cutover never had a
  // dispatch here, and reads as a real one without this.
  { key: "entrySource", label: "Origin", accessor: (row) => entrySourceChip(row.entrySource).label, sortable: true, filter: "select", filterOptions: entrySourceOptions(), minWidth: 150, render: (row) => { const chip = entrySourceChip(row.entrySource); return <span className={`rounded-full px-2 py-0.5 text-xs ${chip.style}`}>{chip.label}</span>; } },
  { key: "saleNo", label: "First sale", accessor: (row) => row.saleNo ?? null, sortable: true, filter: "text", render: (row) => row.saleNo ?? "—" },
  { key: "soldSaleNo", label: "Sold sale", accessor: (row) => row.soldSale ?? null, sortable: true, filter: "text", render: (row) => row.soldSale ?? "—" },
  { key: "broker", label: "Broker", accessor: (row) => row.broker, sortable: true, filter: "select" },
  { key: "invoiceNo", label: "Invoice(s)", accessor: (row) => row.invoiceNo, sortable: true, filter: "text", cellClassName: "font-medium" },
  { key: "lotNo", label: "Lot no.", accessor: (row) => row.lotNo ?? null, sortable: true, filter: "text", render: (row) => row.lotNo ?? "—" },
  { key: "grade", label: "Grade", accessor: (row) => row.grade ?? null, sortable: true, filter: "select", render: (row) => row.grade ?? "—" },
  { key: "bags", label: "Bags", accessor: (row) => row.bags ?? null, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums", render: (row) => row.bags ?? "—" },
  { key: "kgPerBag", label: "kg/bag", accessor: (row) => row.kgPerBag ?? null, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums", render: (row) => row.kgPerBag != null ? row.kgPerBag.toFixed(2) : "—" },
  { key: "reprintSales", label: "Re-printed sales", accessor: (row) => row.reprintSales, sortable: true, filter: "text" },
  { key: "totalSampleKg", label: "Total sample kg", accessor: (row) => row.totalSampleKg, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums", render: (row) => row.totalSampleKg.toFixed(2) },
  { key: "remainingNetKg", label: "Remaining kg", accessor: (row) => row.remainingNetKg, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums", render: (row) => row.remainingNetKg.toFixed(2) },
  { key: "actualSoldKg", label: "Actual sold kg", accessor: (row) => row.actualSoldKg ?? null, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums", render: (row) => row.actualSoldKg != null ? row.actualSoldKg.toFixed(2) : "—" },
  { key: "history", label: "History", accessor: (row) => row.history, filter: "text", cellClassName: "min-w-64 text-xs text-stone-500 dark:text-stone-400" },
  { key: "dispatchDate", label: "Invoice date", accessor: (row) => row.dispatchDate ?? null, sortable: true, searchInput: "date", cellClassName: "tabular-nums", render: (row) => row.dispatchDate ?? "—" },
  { key: "saleDate", label: "Sale date", accessor: (row) => row.saleDate ?? null, sortable: true, searchInput: "date", cellClassName: "tabular-nums", render: (row) => row.saleDate ?? "—" },
  { key: "source", label: "Source", accessor: (row) => row.source ?? null, sortable: true, filter: "select", render: (row) => row.source ?? "—" },
  { key: "stateLabel", label: "State", accessor: (row) => row.stateLabel, sortable: true, filter: "select", filterOptions: stateBucketOptions(LOT_STATES), render: (row) => <span className={`rounded-full px-2 py-0.5 text-xs ${row.stateStyle}`}>{row.stateLabel}</span> },
  { key: "reprintCount", label: "Re-print count", accessor: (row) => row.reprintCount, sortable: true, headerClassName: "text-right", cellClassName: "text-right tabular-nums" },
];

function definition(candidates: HistoricReprintCandidate[], grades: ReprintGradeOption[], today: string): ListDefinition<ReprintOverviewRow> {
  type Input = InlineField<ReprintOverviewRow>;
  const historic = (draft: Draft<ReprintOverviewRow>) => draft.changes.mode === "historic";
  const outstanding = (spec: InputSpec): Input => draft => historic(draft) ? null : spec;
  const sample = ({ changes }: Draft<ReprintOverviewRow>) =>
    grades.find(grade => grade.code === changes.grade)?.sampleWeight ?? "";
  const inputs: Partial<Record<string, Input>> = {
    saleNo: outstanding({ name: "target_sale_no", required: true, placeholder: "e.g. 0016", formatOnBlur: formatSaleNo }),
    soldSaleNo: outstanding({ name: "sold_sale_no", placeholder: "Blank if unsold", formatOnBlur: formatSaleNo }),
    broker: outstanding({ name: "broker_id", required: true, source: "auction.brokers" }),
    invoiceNo: outstanding({ name: "invoice_no", required: true, placeholder: "e.g. 0909", formatOnBlur: formatFourDigitNo,
      hint: "Include a prefix or use the active one." }),
    grade: outstanding({ source: "auction.grades", required: true, track: true, clear: ["totalSampleKg"] }),
    bags: outstanding({ type: "number", min: 1, required: true, value: 10, track: true }),
    kgPerBag: outstanding({ name: "kg_per_bag", type: "number", min: 0, step: 0.01, required: true, track: true }),
    totalSampleKg: draft => historic(draft) ? null : ({
      name: "sample_allowance", type: "number", min: 0, step: 0.01, track: true,
      resetKey: draft.changes.grade, value: sample(draft),
    }),
    remainingNetKg: draft => {
      if (historic(draft)) return null;
      const { bags = "10", kgPerBag = "0", totalSampleKg } = draft.changes;
      const gross = Number(bags) * Number(kgPerBag);
      const taken = Number(totalSampleKg ?? sample(draft));
      return { locked: true, value: Math.max(0, gross - taken).toFixed(2), hint: `Gross ${gross.toFixed(2)} kg` };
    },
    dispatchDate: outstanding({ name: "dispatch_date", type: "date", required: true, value: today }),
    saleDate: outstanding({ name: "sale_date", type: "date", required: true, value: today }),
  };
  const columns: EntityListColumn<ReprintOverviewRow>[] = [
    { key: "mode", label: "Registration", createOnly: true, minWidth: 215,
      input: { value: "outstanding", track: true, clear: ["grade", "bags", "kgPerBag", "totalSampleKg"], choices: [
        { value: "outstanding", label: "Outstanding lot" }, { value: "historic", label: "Already entered" },
      ] } },
    { key: "lot_id", label: "Historic lot", createOnly: true, minWidth: 240,
      input: draft => historic(draft) ? { required: true, options: candidates.map(c => ({ value: c.id, label: c.label })),
        hint: candidates.length ? undefined : "No eligible lots outside a re-print chain." } : null },
    { key: "additional_sample_kg", label: "Extra sample kg", createOnly: true, minWidth: 180,
      input: draft => historic(draft) ? { type: "number", min: 0, step: 0.01, value: 0 } : null },
    { key: "reason", label: "Reason", createOnly: true, minWidth: 230, input: { type: "textarea" } },
    ...COLUMNS.map(column => ({ ...column, input: inputs[column.key] })),
  ];
  return { columns, selectionMode: "single", add: true };
}

export function ReprintOverviewTable({
  rows,
  historicCandidates,
  canRegisterHistoric,
  today,
  grades,
}: {
  rows: ReprintOverviewRow[];
  historicCandidates: HistoricReprintCandidate[];
  canRegisterHistoric: boolean;
  today: string;
  grades: ReprintGradeOption[];
}) {
  return (
    <EntityList
      initialRows={rows}
      resource={{ key: "auction.reprint-overview" }}
      definition={definition(historicCandidates, grades, today)}
      getId={(row) => row.id}
      rowLabel={(row) => `invoice ${row.invoiceNo}`}
      canCreate={canRegisterHistoric}
      create={{
        action: registerReprintEntry,
        label: "Register re-print",
        inline: true,
        saveLabel: "Register re-print",
        disabledReason: "Only the owner can register a re-print.",
      }}
      emptyMessage="No invoices have been marked for re-print yet."
      filteredEmptyMessage="No re-print lots match these filters."
    />
  );
}
