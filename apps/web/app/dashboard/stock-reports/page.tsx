import { loadListResource } from "@/lib/list-resource-registry";
import { StockReportList } from "@/lib/modules/production/stock-reports/stock-report-list";

export default async function StockReportsPage() {
  const result = await loadListResource({ key: "stock.reports" });
  if (!result.ok) throw new Error(result.error);
  return <StockReportList rows={result.rows} />;
}
