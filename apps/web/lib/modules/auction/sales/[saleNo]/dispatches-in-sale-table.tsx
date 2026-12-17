"use client";

import Link from "next/link";
import { entrySourceChip, entrySourceOptions } from "@/lib/modules/auction/entry-source";
import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";

export type DispatchInSaleRow = {
  id: string;
  saleNo: string;
  broker: string;
  dispatchDate: string | null;
  saleDate: string | null;
  lotsCount: number;
  statusChips: { label: string; style: string; count: number }[];
  soldLots: number;
  reprintLots: number;
  statusLabel: string;
  statusStyle: string;
  /** `invoice` | `reprint-register` — which screen opened this dispatch invoice. */
  entrySource: string | null;
};

const COLUMNS: EntityListColumn<DispatchInSaleRow>[] = [
  { key: "saleNo", label: "Dispatch invoice no.", accessor: (row) => row.saleNo, sortable: true, filter: "text", lov: false, cellClassName: "font-medium", render: (row) => <Link href={`/dashboard/auction/${row.id}`} className="text-green-700 hover:underline dark:text-green-400">{row.saleNo}</Link> },
  { key: "broker", label: "Broker", accessor: (row) => row.broker, sortable: true, filter: "select" },
  { key: "statusLabel", label: "Dispatch invoice status", accessor: (row) => row.statusLabel, sortable: true, filter: "select", render: (row) => <span className={`rounded-full px-2 py-0.5 text-xs ${row.statusStyle}`}>{row.statusLabel}</span> },
  // A cutover re-print register carries no dispatch — saying so here stops it
  // being read as tea this sale actually sent to the broker.
  { key: "entrySource", label: "Origin", accessor: (row) => entrySourceChip(row.entrySource).label, sortable: true, filter: "select", filterOptions: entrySourceOptions(), minWidth: 150, render: (row) => { const chip = entrySourceChip(row.entrySource); return <span className={`rounded-full px-2 py-0.5 text-xs ${chip.style}`}>{chip.label}</span>; } },
  { key: "dispatchDate", label: "Invoice date", accessor: (row) => row.dispatchDate ?? null, sortable: true, lov: false, searchInput: "date", cellClassName: "text-stone-600 dark:text-stone-400", render: (row) => row.dispatchDate ?? "—" },
  { key: "saleDate", label: "Sale date", accessor: (row) => row.saleDate ?? null, sortable: true, lov: false, searchInput: "date", cellClassName: "text-stone-600 dark:text-stone-400", render: (row) => row.saleDate ?? "—" },
  { key: "lotsCount", label: "Lots", accessor: (row) => row.lotsCount, sortable: true, lov: false, searchInput: "number", headerClassName: "text-right", cellClassName: "text-right tabular-nums" },
  { key: "statusChips", label: "Lot statuses", render: (row) => <div className="flex flex-wrap gap-1.5">{row.statusChips.map((item) => <span key={item.label} className={`rounded-full px-2 py-0.5 text-xs ${item.style}`}>{item.label}: {item.count}</span>)}</div> },
  { key: "soldLots", label: "Sold", accessor: (row) => row.soldLots, sortable: true, lov: false, searchInput: "number", headerClassName: "text-right", cellClassName: "text-right tabular-nums" },
  { key: "reprintLots", label: "Re-print", accessor: (row) => row.reprintLots, sortable: true, lov: false, searchInput: "number", headerClassName: "text-right", cellClassName: "text-right tabular-nums" },
];

const LIST: ListDefinition<DispatchInSaleRow> = { columns: COLUMNS, selectionMode: "single" };

export function DispatchesInSaleTable({ rows }: { rows: DispatchInSaleRow[] }) {
  return (
    <EntityList
      scope="dispatches-in-sale"
      initialRows={rows}
      definition={LIST}
      getId={(row) => row.id}
      rowLabel={(row) => `dispatch invoice ${row.saleNo}`}
      title="Dispatch invoices in sale"
      emptyMessage="No dispatch invoices are linked to this sale."
      filteredEmptyMessage="No dispatch invoices match these filters."
    />
  );
}
