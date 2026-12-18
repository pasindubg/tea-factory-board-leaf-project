import { SubmitButton } from "@/components/submit-button";
import { ConfirmSubmitButton } from "@/components/confirmation-dialog";
import { invoiceMatchKey, validateValuationProceeds, type ParsedValuation } from "@tea/api";
import { confirmValuation, rejectImport } from "@/lib/modules/auction/actions";
import { canonicalGrade, gradeAliasMap } from "@/lib/modules/auction/_actions/_shared";
import { formatSaleNo, saleNoKey } from "@/lib/modules/auction/sale-number";
import { applyServerListSearch } from "@/lib/framework/lists/list-search-state";
import type { requirePageAccess } from "@/lib/profile";
import { ValuationTable, type ValuationTableRow } from "./valuation-table";

type Ctx = Awaited<ReturnType<typeof requirePageAccess>>;

export async function ValuationContent({
  supabase,
  profile,
  saleId,
  importId,
}: {
  supabase: Ctx["supabase"];
  profile: Ctx["profile"];
  saleId: string;
  importId: string;
}) {
  const { data: imp } = await supabase
    .from("doc_imports")
    .select("parsed_json, status, source_filename")
    .eq("id", importId)
    .single();
  if (!imp?.parsed_json) {
    return <p className="text-sm text-stone-500 dark:text-stone-400">Staged import not found.</p>;
  }

  const { data: sale } = await supabase.from("auction_sales").select("sale_no, target_sale_no, broker_id").eq("id", saleId).single();
  // Match broker-wide: a Not Valued invoice may reappear in a later sale's
  // valuation while remaining attached to its original Dispatch Invoice.
  const { data: brokerInvoices } = await supabase
    .from("auction_sales")
    .select("id")
    .eq("factory_id", profile.factory_id)
    .eq("broker_id", sale?.broker_id as string);
  const brokerInvoiceIds = (brokerInvoices ?? []).map((invoice) => invoice.id as string);
  const { data: lotRows } = brokerInvoiceIds.length > 0
    ? await supabase.from("auction_lots").select("invoice_no, provisional_sale_no, final_sale_no, lot_invoices(invoice_no)").in("sale_id", brokerInvoiceIds)
    : { data: [] };
  // A broker's valuation report only ever prints the bare invoice sequence
  // ("0003"), never the factory's index-cycle prefix ("26I01-0003") — match on
  // the normalized key, not the display string.
  const known = new Map<string, { provisionalSaleNo: string | null; finalSaleNo: string | null }>();
  for (const lot of (lotRows ?? []) as { invoice_no: string | null; provisional_sale_no: string | null; final_sale_no: string | null; lot_invoices?: { invoice_no: string | null }[] | null }[]) {
    const assignment = { provisionalSaleNo: lot.provisional_sale_no, finalSaleNo: lot.final_sale_no };
    if (lot.invoice_no) known.set(invoiceMatchKey(lot.invoice_no), assignment);
    for (const invoice of lot.lot_invoices ?? []) {
      if (invoice.invoice_no) known.set(invoiceMatchKey(invoice.invoice_no), assignment);
    }
  }

  const aliases = await gradeAliasMap(supabase, profile.factory_id);
  const rawParsed = imp.parsed_json as ParsedValuation;
  const parsed: ParsedValuation = {
    ...rawParsed,
    lots: rawParsed.lots.map((lot) => ({ ...lot, grade: canonicalGrade(lot.grade, aliases) })),
  };
  const confirmed = imp.status === "confirmed";
  const reportSaleNo = formatSaleNo(parsed.saleNo);
  const invoiceSaleNo = formatSaleNo((sale?.target_sale_no as string | null) ?? (sale?.sale_no as string | null));
  const proceedsValidation = validateValuationProceeds(parsed.lots);
  const proceedsByInvoice = new Map(proceedsValidation.rows.map((row) => [`${row.invoiceNo}:${row.lotNo}`, row]));
  const matched = parsed.lots.filter((l) => known.has(invoiceMatchKey(l.invoiceNo))).length;
  // Matching is broker-wide, so a hit on another sale's lot is not evidence the
  // report belongs here — confirm_auction_valuation refuses on exactly this.
  const matchedHere = parsed.lots.filter((l) => {
    const assignment = known.get(invoiceMatchKey(l.invoiceNo));
    if (!assignment) return false;
    return saleNoKey(formatSaleNo(assignment.finalSaleNo ?? assignment.provisionalSaleNo)) === saleNoKey(invoiceSaleNo);
  }).length;
  const tableRows: ValuationTableRow[] = parsed.lots.map((l) => ({
    ...(() => {
      const assignment = known.get(invoiceMatchKey(l.invoiceNo));
      const currentSaleNo = formatSaleNo(assignment?.finalSaleNo ?? assignment?.provisionalSaleNo);
      return { currentSaleNo, outcome: assignment ? (saleNoKey(currentSaleNo) === saleNoKey(reportSaleNo) ? "Confirm sale" : `Move to ${reportSaleNo}`) : "No invoice" };
    })(),
    id: `${l.invoiceNo}:${l.lotNo}`,
    invoiceNo: l.invoiceNo,
    lotNo: l.lotNo,
    grade: l.grade,
    netWt: l.netWt,
    priceMin: l.priceMin,
    priceMax: l.priceMax,
    projectedProceeds: l.projectedProceeds,
    expectedProceeds: proceedsByInvoice.get(`${l.invoiceNo}:${l.lotNo}`)?.expectedProceeds ?? l.netWt * l.priceMin,
    proceedsVariance: proceedsByInvoice.get(`${l.invoiceNo}:${l.lotNo}`)?.variance ?? 0,
    proceedsTallies: proceedsByInvoice.get(`${l.invoiceNo}:${l.lotNo}`)?.tallies ?? false,
    tastingNote: l.tastingNote,
    matched: known.has(invoiceMatchKey(l.invoiceNo)),
  }));

  const visibleTableRows = await applyServerListSearch(supabase, profile, "valuation-lines", tableRows);

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-stone-800 dark:text-stone-100">Valuation review</h3>
        <p className="text-sm text-stone-500 dark:text-stone-400">
          Report for sale {reportSaleNo || "—"} · on dispatch invoice sale {invoiceSaleNo || "—"} · {parsed.lots.length} lots · {matched} match an acknowledged lot
        </p>
      </div>

      {!confirmed && matchedHere === 0 && (
        <div role="alert" className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-300">
          <p className="font-medium">This report cannot be confirmed against this dispatch invoice.</p>
          <p className="mt-1">
            None of its {parsed.lots.length} invoice(s) match a lot in sale {invoiceSaleNo || "—"}
            {matched > 0 ? ` (${matched} matched lots in other sales)` : ""}. The report itself is for
            sale {reportSaleNo || "—"}. Upload this broker&apos;s valuation for sale {invoiceSaleNo || "—"}, or reject this document.
          </p>
        </div>
      )}
      {!confirmed && matchedHere > 0 && matched < parsed.lots.length && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950 dark:text-amber-400">
          {parsed.lots.length - matched} of {parsed.lots.length} invoice(s) in this report have no lot on this broker — only the {matched} matched will be recorded.
        </p>
      )}

      {confirmed && (
        <p className="rounded-md bg-green-50 dark:bg-green-950 px-3 py-2 text-sm text-green-800 dark:text-green-400">
          Valuations confirmed and applied.
        </p>
      )}
      {parsed.issues.length > 0 && (
        <div className="rounded-md bg-amber-50 dark:bg-amber-950 px-3 py-2 text-sm text-amber-800 dark:text-amber-400">
          <p className="font-medium">Parse warnings:</p>
          <ul className="ml-4 list-disc">
            {parsed.issues.map((i, idx) => (
              <li key={idx}>{i}</li>
            ))}
          </ul>
        </div>
      )}

      <section className={`rounded-xl border p-4 ${proceedsValidation.summary.tallies ? "border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/40" : "border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/40"}`} aria-label="Valuation proceeds validation">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-stone-800 dark:text-stone-100">Valuation proceeds validation</h3>
            <p className="mt-1 text-sm text-stone-600 dark:text-stone-300">Each row: net weight × lower valuation per kg. The report totals compare Σ(net weight × lower valuation) with Σ(reported proceeds).</p>
          </div>
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${proceedsValidation.summary.tallies ? "bg-green-200 text-green-900 dark:bg-green-900 dark:text-green-100" : "bg-amber-200 text-amber-900 dark:bg-amber-900 dark:text-amber-100"}`}>{proceedsValidation.summary.tallies ? "Tallies" : "Does not tally"}</span>
        </div>
        <dl className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div><dt className="text-xs text-stone-500 dark:text-stone-400">Tallying lots</dt><dd className="mt-1 font-semibold text-stone-800 dark:text-stone-100">{proceedsValidation.summary.tallyingLots} / {parsed.lots.length}</dd></div>
          <div><dt className="text-xs text-stone-500 dark:text-stone-400">Σ(net kg × lower Rs/kg)</dt><dd className="mt-1 font-semibold tabular-nums text-stone-800 dark:text-stone-100">Rs. {proceedsValidation.summary.expectedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
          <div><dt className="text-xs text-stone-500 dark:text-stone-400">Σ(reported proceeds)</dt><dd className="mt-1 font-semibold tabular-nums text-stone-800 dark:text-stone-100">Rs. {proceedsValidation.summary.reportedTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
          <div><dt className="text-xs text-stone-500 dark:text-stone-400">Difference</dt><dd className={`mt-1 font-semibold tabular-nums ${proceedsValidation.summary.tallies ? "text-green-800 dark:text-green-300" : "text-amber-800 dark:text-amber-300"}`}>Rs. {proceedsValidation.summary.variance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</dd></div>
        </dl>
      </section>

      <ValuationTable rows={visibleTableRows} />

      {!confirmed && (
        <div className="flex gap-3">
          {matchedHere > 0 && (
            <form action={confirmValuation.bind(null, importId, saleId)}>
              <SubmitButton
                pendingText="Saving…"
                variant="primary"
                className="rounded-md px-4 py-2 text-sm"
              >
                Confirm — record {matched} valuation(s)
              </SubmitButton>
            </form>
          )}
          <form action={rejectImport.bind(null, importId, saleId)}>
            <ConfirmSubmitButton
              title="Reject Valuation Report?"
              description="This discards the staged valuation only. The sale, Dispatch Invoice, and lots will remain unchanged."
              confirmLabel="Reject valuation"
              className="rounded-md border border-stone-300 dark:border-stone-600 px-4 py-2 text-sm text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800"
            >
              Reject
            </ConfirmSubmitButton>
          </form>
        </div>
      )}
    </div>
  );
}
