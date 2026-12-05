"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { TeaStockReportRow } from "@/lib/list-resources";
import { formatDateTime } from "@/lib/dates";

const columns: EntityListColumn<TeaStockReportRow>[] = [
  { key: "reportedDate", label: "Reported date and time", accessor: row => row.reportedDate,
    render: row => formatDateTime(row.reportedAt), searchInput: "date", sortable: true },
  { key: "grade", label: "Tea grade", accessor: row => row.grade, lovSource: "stock.grades", sortable: true },
  { key: "quantityKg", label: "Remaining kg", accessor: row => row.quantityKg, searchInput: "number", sortable: true },
  { key: "reporter", label: "Reported by", accessor: row => row.reporter, sortable: true },
];

export function StockReportList({ rows }: { rows: TeaStockReportRow[] }) {
  return <EntityList resource={{ key: "stock.reports" }} definition={{ columns }} initialRows={rows}
    getId={row => row.id} rowLabel={row => row.grade} emptyMessage="No tea stock has been recorded yet." />;
}
