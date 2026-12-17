import Link from "next/link";
import { storageFor } from "@/lib/db/storage";
import { requirePageAccess } from "@/lib/profile";
import { loadListResource } from "@/lib/list-resource-registry";
import { DispatchDetailEditor } from "@/lib/modules/auction/[saleId]/dispatch-detail-editor";
import { colomboToday, nextDispatchNo } from "@/lib/modules/auction/_actions/_shared";
import { formatFourDigitNo, formatSaleNo } from "@/lib/modules/auction/sale-number";
import { resolveInvoicePrefix } from "@/lib/modules/auction/invoice-number";

export default async function SaleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ saleId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const { supabase, profile } = await requirePageAccess("auction-invoice-detail");
  const isOwner = profile.role === "owner";
  const { saleId } = await params;
  const { error, notice } = await searchParams;

  const { data: sale } = await supabase
    .from("auction_sales")
    .select("id, broker_id, sale_no, target_sale_no, dispatch_date, sale_date, prompt_date, status, selling_mark_id, broker_lorry_no, driver_name, transporter, bundled_dispatch_id, created_date, brokers(name)")
    .eq("id", saleId)
    .single();

  if (!sale) {
    return (
      <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-8 text-center text-stone-500 dark:text-stone-400">
        Dispatch invoice not found.{" "}
        <Link href="/dashboard/auction/new" className="text-green-700 dark:text-green-400 hover:underline">
          Back to Dispatch Invoice Details
        </Link>
      </div>
    );
  }

  const broker = (sale.brokers as unknown as { name: string } | null)?.name ?? "—";
  const [{ data: marks }, { data: grades }, lotResult, { data: saleLines }, dispatchResult, { data: brokers }, { data: dispatchPrefixRows }, { data: lotPrefixRows }] = await Promise.all([
    supabase.from("marks").select("id, code, name").order("code"),
    supabase.from("auction_grades").select("id, code, name, sample_weight, default_kg_per_bag").eq("active", true).order("sort_order").order("code"),
    loadListResource({ key: "auction.dispatch-lots", params: { saleId } }),
    supabase.from("sale_lines").select("lot_id").eq("sale_id", saleId),
    loadListResource({ key: "auction.dispatches" }),
    supabase.from("brokers").select("id, name").order("name"),
    supabase.from("invoice_number_prefixes").select("id, prefix, active").eq("category", "broker_invoice").order("prefix"),
    supabase.from("invoice_number_prefixes").select("id, prefix, active").eq("category", "regular_invoice").order("prefix"),
  ]);
  if (!lotResult.ok) throw new Error(lotResult.error);
  if (!dispatchResult.ok) throw new Error(dispatchResult.error);
  const sellingMark = (marks ?? []).find((mark) => mark.id === (sale as { selling_mark_id?: string | null }).selling_mark_id);
  const currentDispatch = dispatchResult.rows.find((dispatch) => dispatch.id === saleId);

  // The printed estate invoice carries the factory's own letterhead.
  const { data: factory } = await supabase
    .from("factories")
    .select("name, logo_path, elevation")
    .eq("id", profile.factory_id)
    .single();
  const { data: signedLogo } = factory?.logo_path
    ? await storageFor(supabase, profile.factory_id).from("factory-branding").createSignedUrl(factory.logo_path, 60 * 60 * 24)
    : { data: null };

  const soldLotIds = (saleLines ?? []).map((line) => line.lot_id as string).filter(Boolean);

  const dispatchPrefixes = (dispatchPrefixRows ?? []) as { id: string; prefix: string; active: boolean }[];
  const lotPrefixes = (lotPrefixRows ?? []) as { id: string; prefix: string; active: boolean }[];
  const activeDispatchPrefixResult = await resolveInvoicePrefix({
    supabase, factoryId: profile.factory_id, category: "broker_invoice", role: profile.role,
  });
  const nextInvoiceNo = activeDispatchPrefixResult.ok && !activeDispatchPrefixResult.needsApproval
    ? await nextDispatchNo(supabase, profile.factory_id, activeDispatchPrefixResult.prefix.prefix)
    : "";

  // The lorry belongs to the physical dispatch — one vehicle takes the whole
  // load — so an invoice that records none of its own shows and prints the
  // dispatch's. An invoice that DOES carry its own still wins, for the load
  // that genuinely split across vehicles.
  const bundledDispatchId = (sale as { bundled_dispatch_id?: string | null }).bundled_dispatch_id ?? null;
  const { data: carrier } = bundledDispatchId
    ? await supabase
        .from("auction_bundled_dispatches")
        .select("broker_lorry_no, driver_name, transporter")
        .eq("id", bundledDispatchId)
        .eq("factory_id", profile.factory_id)
        .maybeSingle()
    : { data: null };

  return (
    <div className="space-y-8">
      {error && <p className="rounded-md bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-700 dark:text-red-400">{error}</p>}
      {notice && <p className="rounded-md bg-green-50 dark:bg-green-950 px-3 py-2 text-sm text-green-800 dark:text-green-400">{notice}</p>}

      <DispatchDetailEditor
        sale={{
          id: sale.id as string,
          sale_no: formatFourDigitNo(sale.sale_no as string | null),
          target_sale_no: formatSaleNo((sale as { target_sale_no?: string | null }).target_sale_no),
          dispatch_date: sale.dispatch_date as string | null,
          sale_date: sale.sale_date as string | null,
          prompt_date: sale.prompt_date as string | null,
          status: sale.status as string | null,
          selling_mark_id: (sale as { selling_mark_id?: string | null }).selling_mark_id ?? null,
          selling_mark: sellingMark ? `${sellingMark.code as string}${sellingMark.name ? ` — ${sellingMark.name as string}` : ""}` : null,
          selling_mark_code: (sellingMark?.code as string | undefined) ?? null,
          selling_mark_name: (sellingMark?.name as string | undefined) ?? null,
          broker_lorry_no: (sale as { broker_lorry_no?: string | null }).broker_lorry_no || (carrier?.broker_lorry_no as string | null) || null,
          driver_name: (sale as { driver_name?: string | null }).driver_name || (carrier?.driver_name as string | null) || null,
          transporter: (sale as { transporter?: string | null }).transporter || (carrier?.transporter as string | null) || null,
          bundle_dispatch_no: currentDispatch?.bundle_dispatch_no ?? null,
          bundled_dispatch_id: bundledDispatchId,
          created_date: (sale as { created_date?: string | null }).created_date ?? null,
        }}
        dispatches={dispatchResult.rows}
        broker={broker}
        factory={{
          name: factory?.name ?? "",
          logoUrl: signedLogo?.signedUrl ?? null,
          elevation: (factory?.elevation as string | null) ?? null,
        }}
        rows={lotResult.rows}
        isOwner={isOwner}
        marks={(marks ?? []).map((m) => ({ id: m.id as string, code: m.code as string, name: m.name as string | null }))}
        grades={(grades ?? []).map((grade) => {
          const g = grade as { sample_weight?: string | number | null; default_kg_per_bag?: string | number | null };
          return {
            code: grade.code as string,
            name: grade.name as string,
            sampleWeight: g.sample_weight == null ? null : Number(g.sample_weight),
            defaultKgPerBag: g.default_kg_per_bag == null ? null : Number(g.default_kg_per_bag),
          };
        })}
        soldLotIds={soldLotIds}
        lotPrefixes={lotPrefixes}
        creation={{
          brokers: (brokers ?? []).map((item) => ({ id: item.id as string, name: item.name as string })),
          marks: (marks ?? []).map((item) => ({ id: item.id as string, code: item.code as string, name: item.name as string | null })),
          invoiceDate: colomboToday(),
          nextDispatchNo: nextInvoiceNo,
          prefixes: dispatchPrefixes,
          dispatchHistory: dispatchResult.rows.map((dispatch) => ({
              saleNo: dispatch.sale_no,
              targetSaleNo: dispatch.target_sale_no,
              dispatchDate: dispatch.dispatch_date,
              saleDate: dispatch.sale_date,
              brokerId: dispatch.broker_id,
              brokerName: dispatch.brokers?.name ?? null,
              sellingMarkId: dispatch.selling_mark_id,
              sellingMark: dispatch.selling_mark,
          })),
        }}
      />
    </div>
  );
}
