import "server-only";
import { workspaceAllows } from "@/lib/workspace-policy";
import { NextResponse } from "next/server";
import { requireMobileProfile } from "@/lib/neon/mobile-session";
import { MOBILE_SUPPLIER_REGISTRATION_ROLES } from "@/lib/roles";
import { mobileRegistrationLineIds } from "@/lib/modules/leaf-handling/mobile-driver-lines";

import { invoiceMatchKey } from "@tea/api";
import { JOB_DEFINITIONS, JOB_STATE_CHIPS, isJobKey, type JobKey, type JobRunStatus } from "@/lib/background-jobs";
import { storageFor } from "@/lib/db/storage";
import { friendlyError } from "@/lib/errors";
import type { ListRefreshResult } from "@/lib/framework/lists/list-mutations";
import { isListResourceKey, type BackgroundJobListRow, type ListResourceKey, type ListResourceRequest, type ListResourceRow, type ListResourceSearch } from "@/lib/list-resources";
import { parseListScopeParams, parseNoListParams, parseOptionalUuidListParams, parsePaymentPeriodParams, parseTwoUuidListParams, parseUuidListParams, parseWeighingListParams } from "@/lib/framework/lists/list-resource-validation";
import { requireModuleAccess, requirePageAccess, requireProfile } from "@/lib/profile";
import { formatFourDigitNo, formatSaleNo, saleNoKey, saleNoMatches } from "@/lib/modules/auction/sale-number";
import { brokerSaleKey, isNotValuedLot, isUnsoldLot, soldBrokerSaleKeys, stateBucket } from "@/lib/modules/auction/state-buckets";
import { DOC_TYPE_LABELS, docStatus, computeActiveDocumentIds, type AuctionDocType } from "@/lib/modules/auction/doc-status";
import { ALL_WEB_ROLES, PAGE_DEFINITIONS, roleMayPerformPageAction, type Role } from "@/lib/roles";
import { dayRange } from "@/lib/dates";
import { mergeAdvancedQuery, mergeListCriteria, resolveListSearchState } from "@/lib/framework/lists/list-search-state";
import {
  applyAdvancedQuery,
  applyListFilters,
  applyListPage,
  DEFAULT_LIST_PAGE_SIZE,
  filterRowsByAdvancedQuery,
  filterRowsByCriteria,
  splitPage,
  activeEmbeds,
  embedSelect,
  type ResourceSearchConfig,
} from "@/lib/framework/lists/list-search-query";

type AccessContext = Awaited<ReturnType<typeof requireModuleAccess>>;

/** Native lists use the same server-owned registry with bearer authentication.
 * Neither a table name nor tenant/actor predicates can come from the phone. */
export async function loadMobileRegistrationResource(request: Request, input: unknown) {
  const candidate = input as { key?: unknown; params?: unknown } | null;
  if (!candidate || (candidate.key !== "field.lines" && candidate.key !== "field.line-suppliers")) {
    return NextResponse.json({ error: "Unknown list resource." }, { status: 400 });
  }
  const parsed = candidate.key === "field.lines"
    ? parseNoListParams(candidate.params)
    : parseUuidListParams(candidate.params, "lineId");
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const caller = await requireMobileProfile(request, MOBILE_SUPPLIER_REGISTRATION_ROLES, "registration");
  if (caller instanceof Response) return caller;
  if (!caller.deviceBound) return NextResponse.json({ error: "Sign in on your registered phone to view supplier registration." }, { status: 403 });
  const { supabase } = caller;
  const lineIds = await mobileRegistrationLineIds(caller);
  if (candidate.key === "field.lines") {
    if (lineIds?.length === 0) return NextResponse.json({ ok: true, rows: [] });
    let query = supabase.from("lines").select("id, line_no, name, vehicles(vehicle_no)").eq("active", true);
    if (lineIds) query = query.in("id", lineIds);
    const { data, error } = await query.order("line_no");
    if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
    return NextResponse.json({ ok: true, rows: data ?? [] });
  }
  const lineId = (parsed.value as { lineId: string }).lineId;
  if (lineIds && !lineIds.includes(lineId)) return NextResponse.json({ error: "This line is not assigned to your Driver user." }, { status: 404 });
  const line = await supabase.from("lines").select("id").eq("id", lineId).eq("active", true).maybeSingle();
  if (line.error || !line.data) return NextResponse.json({ error: "This line is not available in your factory." }, { status: 404 });
  const { data, error } = await supabase.from("suppliers")
    .select("id, registration_no, customer_no, name, phone, address, latitude, longitude").eq("line_id", lineId).order("name");
  if (error) return NextResponse.json({ error: friendlyError(error) }, { status: 400 });
  return NextResponse.json({ ok: true, rows: data ?? [] });
}
import { readCatalogRows } from "./shared/workforce/catalog-data";
import type { CatalogKind } from "./shared/workforce/catalog";

function workforceCatalogResource(kind: CatalogKind, moduleKey: string): ResourceDefinition {
  return {
    moduleKey,
    parse: parseNoListParams,
    async load({supabase}) { return {ok:true, rows:await readCatalogRows(supabase,kind)}; },
  };
}
import { readRows } from "./shared/workforce/data";
import type { Kind } from "./shared/workforce/model";

function workforceResource(kind: Kind, moduleKey: string): ResourceDefinition {
  return {
    moduleKey,
    parse(input) {
      const month = (input as { month?: unknown } | null)?.month;
      if (typeof month !== "string" || !/^(20\d\d|2100)-(0[1-9]|1[0-2])$/.test(month)
        || Object.keys(input as object).length !== 1) return { ok: false, error: "Invalid month." };
      return { ok: true, value: { month } };
    },
    async load({ supabase }, params) {
      return { ok: true, rows: await readRows(supabase, kind, String(params.month)) };
    },
  };
}

type ResourceParams = Readonly<Record<string, unknown>>;
type ResourceSearchArgs = {
  criteria: Record<string, string>;
  advancedQuery: string | null;
  page: { offset: number; limit: number };
  columns: ResourceSearchConfig;
  /**
   * The single framework-owned way to push this list's search down into SQL:
   * column criteria plus the advanced query, both of which already carry the
   * caller's role lock merged in by loadListResource. Pipe every query a
   * loader builds through this, so a locked role's rows are excluded by the
   * database itself rather than fetched and then dropped in JS.
   *
   * Only keys the resource's `search` config can safely map reach SQL —
   * JS-computed and display-formatted keys are skipped here and left to the
   * row-level filter loadListResource always runs afterwards.
   */
  apply: <Q>(query: Q) => Q;
};
type ResourceLoader = (
  context: AccessContext,
  params: ResourceParams,
  search: ResourceSearchArgs,
) => Promise<ListRefreshResult<unknown>>;

type ResourceDefinition = {
  sharedFlows?: readonly string[] | ((params: ResourceParams) => readonly string[]);
  moduleKey: string | null;
  parse: (input: unknown) => { ok: true; value: ResourceParams } | { ok: false; error: string };
  /**
   * Presence of this field opts the resource into true DB-level search and
   * pagination. Base-table columns are auto-mapped from the UI key
   * (weightKg -> weight_kg) and need no entry; declare only joined columns and
   * JS-computed keys. Omit `search` entirely for resources that must load their
   * full row set (they still get the row-level lock/criteria filter below).
   */
  search?: ResourceSearchConfig;
  load: ResourceLoader;
};

const parseNoParams = parseNoListParams;
const parseSaleParams = (input: unknown) => parseUuidListParams(input, "saleId");
const parseRoleParams = (input: unknown) => parseUuidListParams(input, "roleId");
const parseLineParams = (input: unknown) => parseUuidListParams(input, "lineId");
/** Factory-wide by default; narrowed to one physical dispatch when asked. */
const parseOptionalDispatchParams = (input: unknown) => parseOptionalUuidListParams(input, "dispatchId");

function rateListRows(rows: Record<string, unknown>[]) {
  return rows.map((row) => ({
    id: row.id as string,
    brokerId: row.broker_id as string,
    broker: (row.brokers as { name?: string } | null)?.name ?? "—",
    effectiveFrom: row.effective_from as string,
    brokeragePct: Number(row.brokerage_pct),
    insurancePerKg: Number(row.insurance_per_kg),
    handlingPerKg: Number(row.handling_per_kg),
    eplatformPerKg: Number(row.eplatform_per_kg),
    publicSaleExPerLot: Number(row.public_sale_ex_per_lot),
    documentationPerLot: Number(row.documentation_per_lot),
    govtReliefLoan: Number(row.govt_relief_loan),
    chargesVatPct: Number(row.charges_vat_pct),
    proceedsVatPct: Number(row.proceeds_vat_pct),
  }));
}

type RefreshLotRow = {
  id: string;
  sale_id: string;
  invoice_no: string | null;
  provisional_sale_no: string | null;
  final_sale_no: string | null;
  previous_sale_no: string | null;
  lot_no: string | null;
  grade: string | null;
  bags: number | null;
  kg_per_bag: number | string | null;
  sample_allowance: number | string | null;
  net_wt: number | string | null;
  state: string | null;
  reprint_source_lot_id: string | null;
  skipped_source_lot_id: string | null;
  lot_invoices: { invoice_no: string }[] | null;
  marks: { code: string; name: string | null } | null;
} & LotFlagColumns & EstateInvoiceColumns;

type LotFlagColumns = {
  shutout?: boolean | null;
  shutout_reason?: string | null;
  unsold?: boolean | null;
  reprint?: boolean | null;
  reprint_registered?: boolean | null;
  skipped_sale?: boolean | null;
  skipped_sale_no?: string | null;
  withdrawn?: boolean | null;
  not_valued?: boolean | null;
  missing?: boolean | null;
  settled?: boolean | null;
};

const LOT_FLAG_SELECT = "shutout, shutout_reason, unsold, reprint, reprint_registered, skipped_sale, skipped_sale_no, withdrawn, not_valued, missing, settled";
// The columns of the printed TEA ESTATE INVOICE that only the lot carries.
// Every list that shows a lot invoice selects them, so the same lot reads the
// same everywhere it appears.
const ESTATE_INVOICE_SELECT = "mf_date, bag_type, chest_type, chest_numbers, moisture_level";

// Optional because a list that has no use for them simply leaves them out of
// its select — the ones that do read them fall back to null either way.
type EstateInvoiceColumns = {
  mf_date?: string | null;
  bag_type?: string | null;
  chest_type?: string | null;
  chest_numbers?: string | null;
  moisture_level?: string | number | null;
};

type RefreshInvoiceOverviewLot = {
  id: string;
  sale_id: string;
  assigned_sale_no: string | null;
  dispatch_sale_no: string | null;
  invoice_no: string | null;
  lot_no: string | null;
  grade: string | null;
  bags: number | null;
  kg_per_bag: number | string | null;
  gross_wt: number | string | null;
  sample_allowance: number | string | null;
  net_wt: number | string | null;
  state: string | null;
  reprint_source_lot_id: string | null;
  skipped_source_lot_id: string | null;
  marks: { code: string; name: string | null } | null;
  lot_invoices: { invoice_no: string }[] | null;
  auction_sales: {
    id: string;
    sale_no: string | null;
    target_sale_no: string | null;
    dispatch_date: string | null;
    sale_date: string | null;
    status: string | null;
    broker_id: string | null;
    bundled_dispatch_id: string | null;
    brokers: { name: string } | null;
    marks: { code: string; name: string | null } | null;
  } | null;
} & LotFlagColumns & EstateInvoiceColumns;

type RefreshDispatchLotRow = RefreshLotRow & {
  shutout_reason: string | null;
  lot_source: string | null;
  marks: { code: string; name: string } | null;
};

type RefreshReprintLot = RefreshLotRow & {
  created_at: string | null;
  lot_source: string | null;
  provisional_sale_no: string | null;
  final_sale_no: string | null;
  sale_lines: { net_wt: number | string | null; price_per_kg: number | string | null }[] | null;
  auction_sales: {
    id: string;
    sale_no: string | null;
    target_sale_no: string | null;
    dispatch_date: string | null;
    sale_date: string | null;
    entry_source: string | null;
    brokers: { name: string } | null;
  } | null;
};

/**
 * Groups lots into re-print chains keyed by the earliest ancestor's id,
 * walking reprint_source_lot_id back to its root. A lot with no re-print
 * history at all is its own one-node chain. Shared by the Re-print Overview
 * (one summary row per chain) and any per-lot view that needs to know how
 * many times a lot's whole chain has failed to sell so far.
 */
function groupIntoReprintChains<T extends { id: string; reprint_source_lot_id: string | null }>(
  lots: readonly T[],
): Map<string, T[]> {
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  const rootIdFor = (lot: T) => {
    let current = lot;
    const seen = new Set<string>();
    while (current.reprint_source_lot_id && lotById.has(current.reprint_source_lot_id) && !seen.has(current.id)) {
      seen.add(current.id);
      current = lotById.get(current.reprint_source_lot_id)!;
    }
    return current.id;
  };
  const chains = new Map<string, T[]>();
  for (const lot of lots) {
    const rootId = rootIdFor(lot);
    chains.set(rootId, [...(chains.get(rootId) ?? []), lot]);
  }
  return chains;
}

/**
 * How many times each lot's re-print chain has failed to sell so far, keyed
 * by every lot id in the chain (not just the root) — a lot currently flagged
 * un-sold counts its own failure, unlike the old "how many lots were re-printed
 * FROM this one" count, which was always 0 for the lot that just failed and
 * hasn't been re-catalogued into a child yet.
 */
/**
 * Is this lot a re-print? The stored flag is the authority and always wins — a
 * lot can be a re-print AND a skipped sale (offered, unsold, then catalogued
 * several sales later). The `reprint_source_lot_id` fallback covers rows that
 * predate the flag; a skipped sale now links through `skipped_source_lot_id`
 * instead, so this link means re-print and nothing else.
 */
function isReprintRow(lot: { reprint?: boolean | null; reprint_source_lot_id?: string | null }): boolean {
  return Boolean(lot.reprint) || Boolean(lot.reprint_source_lot_id);
}

/**
 * The row this one continues from, whichever way it got here — a re-print
 * chain or a skipped sale. "Previous sale" and "Next sale" ask about lineage,
 * not about which of the two it was.
 */
const sourceLotId = (lot: { reprint_source_lot_id?: string | null; skipped_source_lot_id?: string | null }) =>
  lot.reprint_source_lot_id ?? lot.skipped_source_lot_id ?? null;

function reprintCountsByLotId(lots: readonly { id: string; reprint_source_lot_id: string | null; unsold?: boolean | null; reprint?: boolean | null }[]): Map<string, number> {
  const chains = groupIntoReprintChains(lots);
  const counts = new Map<string, number>();
  for (const chain of chains.values()) {
    const chainReprintCount = chain.filter((node) => node.unsold || node.reprint).length;
    for (const node of chain) counts.set(node.id, chainReprintCount);
  }
  return counts;
}

function reprintOverviewRows(lots: RefreshReprintLot[]) {
  const lotById = new Map(lots.map((lot) => [lot.id, lot]));
  const chains = groupIntoReprintChains(lots);

  return [...chains.entries()].map(([rootId, unsortedChain]) => {
    const chain = [...unsortedChain].sort((a, b) => String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")));
    const lot = lotById.get(rootId) ?? chain[0];
    const terminal = [...chain].reverse().find((node) => node.state === "sold" || (node.sale_lines?.length ?? 0) > 0);
    // One invoice, one entry. A re-print chain holds the SAME invoice number in
    // two notations: the factory stores its index-cycle prefix ("26I02-0909")
    // while the ACK-created child takes the bare number the broker printed
    // ("0909"). Deduping on the literal string let both survive, so a single
    // invoice read as two ("26I02-0909, 0909"). invoiceMatchKey is the same
    // prefix-blind key reconciliation matches on; the fullest spelling wins so
    // the factory's own reference is what stays on screen.
    const invoiceByKey = new Map<string, string>();
    for (const node of chain) {
      for (const invoice of node.lot_invoices ?? []) {
        const display = formatFourDigitNo(invoice.invoice_no);
        if (!display) continue;
        const key = invoiceMatchKey(invoice.invoice_no) || display;
        const existing = invoiceByKey.get(key);
        if (!existing || display.length > existing.length) invoiceByKey.set(key, display);
      }
    }
    const invoices = [...invoiceByKey.values()];
    const reprintNodes = chain.filter((node) => node.unsold || node.reprint);
    const saleLabel = (node: RefreshReprintLot) => formatSaleNo(node.auction_sales?.target_sale_no ?? node.auction_sales?.sale_no ?? null) || "—";
    const state = stateBucket(terminal?.state ?? chain[chain.length - 1]?.state);
    const totalSampleKg = Math.max(0, ...chain.map((node) => Number(node.sample_allowance ?? 0)));
    const soldLine = terminal?.sale_lines?.[0];
    return {
      id: lot.id,
      dispatchId: lot.auction_sales?.id ?? lot.sale_id,
      dispatchNo: formatFourDigitNo(lot.auction_sales?.sale_no ?? null),
      // The sale this lot was FIRST offered in. The lot's own provisional sale
      // wins over its dispatch invoice's target: a cutover register entry states
      // the original sale on the lot itself.
      saleNo: formatSaleNo(lot.provisional_sale_no ?? lot.auction_sales?.target_sale_no ?? null),
      broker: lot.auction_sales?.brokers?.name ?? "—",
      dispatchDate: lot.auction_sales?.dispatch_date ?? null,
      saleDate: lot.auction_sales?.sale_date ?? null,
      invoiceNo: invoices.length > 0 ? invoices.join(", ") : formatFourDigitNo(lot.invoice_no),
      lotNo: formatFourDigitNo(lot.lot_no),
      grade: lot.grade,
      bags: lot.bags,
      kgPerBag: lot.kg_per_bag != null ? Number(lot.kg_per_bag) : null,
      totalSampleKg,
      remainingNetKg: Number(chain[chain.length - 1]?.net_wt ?? 0),
      actualSoldKg: terminal ? Number(soldLine?.net_wt ?? terminal.net_wt ?? 0) : null,
      reprintSales: reprintNodes.map(saleLabel).join(", ") || "—",
      // Where it actually sold. Normally that is the chain's terminal lot, but
      // a re-print registered at cutover may already know the sale it sold in
      // before any child exists — that is what final_sale_no records.
      soldSale: terminal
        ? saleLabel(terminal)
        : formatSaleNo(chain[chain.length - 1]?.final_sale_no ?? null) || null,
      history: chain.map((node) => `${saleLabel(node)} ${stateBucket(node.state).label}`).join(" → "),
      source: lot.lot_source,
      // Taken from the chain ROOT: it says how this re-print first entered the
      // system, which is exactly what distinguishes a cutover entry from a
      // lot that was really dispatched and then failed to sell.
      entrySource: lot.auction_sales?.entry_source ?? null,
      stateLabel: state.label,
      stateStyle: state.style,
      reprintCount: reprintNodes.length,
    };
  });
}

type RefreshSaleLineRow = {
  lot_id: string | null;
  net_wt: number | string | null;
  price_per_kg: number | string | null;
  proceeds: number | string | null;
  vat_amount: number | string | null;
  on_guarantee: boolean | null;
  buyers: { name: string; vat_no: string | null } | null;
};

/** Exported for tests only — `loadListResource` is the sole runtime entry point. */
export const resources: Record<ListResourceKey, ResourceDefinition> = {
  // Generic, list-agnostic: restores one list instance's saved+locked search
  // state by its own `scope` string. Every list (live or local/side-panel)
  // calls this the same way — nothing here names a specific list.
  "framework.search-state": {
    moduleKey: null,
    parse: parseListScopeParams,
    async load({ supabase, profile }, params) {
      const state = await resolveListSearchState(supabase, profile, params.listScope as string);
      return {
        ok: true,
        rows: [{
          saved: state.saved,
          savedAdvancedQuery: state.savedAdvancedQuery,
          locked: state.locked,
          lockedAdvancedQuery: state.lockedAdvancedQuery,
          canManageLocks: state.canManageLocks,
        }],
      };
    },
  },
  "automations.processes": {
    moduleKey: "scheduled-automations",
    parse: parseNoParams,
    search: {columns:{
      label: {column:"label",mode:"contains"},
      enabled: {column:"enabled",mode:"equals"},
      interval: {column:"interval_minutes",mode:"equals"},
      sourceAt: {column:"source_at",mode:"day"},
    }},
    async load({supabase,profile},_params,search) {
      const {data,error} = await search.apply(supabase.from("automation_processes")
        .select("id,label,program_key,enabled,interval_minutes,revision,source_at,latest,last_failure_at")
        .eq("factory_id",profile.factory_id)).order("label");
      if (error) return {ok:false,error:friendlyError(error)};
      return {ok:true,rows:(data ?? []).map(row=>({
        id:row.id,label:row.label,program:row.program_key,enabled:row.enabled,
        interval:row.interval_minutes,revision:row.revision,sourceAt:row.source_at,
        failed:!!row.last_failure_at,latest:row.latest,
      }))};
    },
  },
  /**
   * Every background job run for this factory, newest first.
   *
   * Framework-level, not module-level: the runs table is shared by every job,
   * and its `job_key` is resolved through JOB_DEFINITIONS for the title and
   * unit names. A key with no definition (an older run of a job since removed)
   * still lists, under its raw key, rather than vanishing.
   */
  "framework.background-jobs": {
    moduleKey: "background-jobs",
    parse: parseNoParams,
    search: {
      columns: {
        jobKey: { column: "job_key", mode: "contains" },
        label: { column: "label", mode: "contains" },
      },
      // Derived from status + heartbeat, and from the metrics json.
      computed: ["stateLabel", "progressLabel", "summary", "startedBy", "durationLabel"],
    },
    async load({ supabase, profile }, _params, search) {
      const { data, error } = await search.apply(
        supabase
          .from("BACKGROUND_JOB_RUNS")
          // `users!started_by`, not plain `users`: the run now points at users
          // twice — who started it and who cancelled it — and PostgREST refuses
          // an embed it cannot attribute to one foreign key.
          .select("id, job_key, label, status, total_units, processed_units, metrics, error, started_at, updated_at, finished_at, users!started_by(name)")
          .eq("factory_id", profile.factory_id),
      ).order("started_at", { ascending: false }).limit(200);
      if (error) return { ok: false, error: friendlyError(error) };

      return {
        ok: true,
        rows: ((data ?? []) as unknown as {
          id: string; job_key: string; label: string | null; status: string;
          total_units: number; processed_units: number; metrics: Record<string, number> | null;
          error: string | null; started_at: string | null; updated_at: string | null; finished_at: string | null;
          users: { name: string } | null;
        }[]).map((run) => {
          // No staleness guess. A quiet heartbeat used to relabel a run as
          // interrupted after two minutes, which reported live work as dead
          // whenever a single unit took longer than that. A run whose worker
          // really is gone is ended by a person from this very page.
          //
          // Cancelled is the one status that reads as something else: to the
          // operator, work they stopped and work that died are the same event,
          // and the stored value keeps them apart for diagnosis.
          const state = (run.status === "cancelled" ? "interrupted" : run.status) as JobRunStatus;
          const chip = JOB_STATE_CHIPS[state] ?? JOB_STATE_CHIPS.failed;
          const definition = isJobKey(run.job_key) ? JOB_DEFINITIONS[run.job_key as JobKey] : null;
          const total = Number(run.total_units ?? 0);
          const processed = Number(run.processed_units ?? 0);
          const unit = definition ? (total === 1 ? definition.unit.one : definition.unit.many) : "units";
          const metrics = run.metrics ?? {};
          const finished = run.finished_at ?? (state === "interrupted" ? run.updated_at : null);
          const elapsedMs = run.started_at && finished
            ? new Date(finished).getTime() - new Date(run.started_at).getTime()
            : null;
          return {
            id: run.id,
            jobKey: run.job_key,
            jobTitle: definition?.title ?? run.job_key,
            label: run.label,
            state: run.status as BackgroundJobListRow["state"],
            stateLabel: chip.label,
            stateStyle: chip.style,
            percent: total > 0 ? Math.min(100, Math.round((processed / total) * 100)) : 0,
            progressLabel: total > 0 ? `${processed} / ${total} ${unit}` : "—",
            totalUnits: total,
            processedUnits: processed,
            startedBy: run.users?.name ?? null,
            startedAt: run.started_at,
            finishedAt: run.finished_at,
            durationLabel: elapsedMs == null
              ? "—"
              : elapsedMs < 60000
                ? `${Math.max(1, Math.round(elapsedMs / 1000))}s`
                : `${Math.floor(elapsedMs / 60000)}m ${Math.round((elapsedMs % 60000) / 1000)}s`,
            // The job's own tallies, flattened so the list stays generic.
            summary: Object.entries(metrics).filter(([, value]) => Number(value) > 0)
              .map(([key, value]) => `${key}: ${value}`).join(" · ") || "—",
            error: run.error,
          };
        }),
      };
    },
  },
  "leaf.weighings": {
    moduleKey: "weighings",
    parse: parseWeighingListParams,
    // suppliers/collectors FKs are NOT NULL, so !inner never drops a real row.
    search: { columns: {
      collectedAt: { column: "collected_at", mode: "day" },
      supplierName: { column: "suppliers.name", mode: "contains", embed: "suppliers" },
      collectorName: { column: "collectors.name", mode: "contains", embed: "collectors" },
      weightKg: { column: "weight_kg", mode: "equals" },
    } },
    async load({ supabase, profile }, params, search) {
      let collectorId = params.collectorId as string | undefined;
      if (profile.role === "collector") {
        const { data: ownCollector } = await supabase.from("collectors").select("id").eq("user_id", profile.id).maybeSingle();
        collectorId = ownCollector?.id as string | undefined;
        if (!collectorId) return { ok: true, rows: [] };
      }
      let query = supabase
        .from("weighings")
        .select("id, weight_kg, collected_at, notes, suppliers!inner(name), collectors!inner(name)");
      if (typeof params.from === "string") query = query.gte("collected_at", dayRange(params.from).start);
      if (typeof params.to === "string") query = query.lt("collected_at", dayRange(params.to).end);
      if (typeof params.supplierId === "string") query = query.eq("supplier_id", params.supplierId);
      if (collectorId) query = query.eq("collector_id", collectorId);
      query = search.apply(query);
      const { data, error } = await applyListPage(query.order("collected_at", { ascending: false }).order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((weighing) => ({
          id: weighing.id,
          collectedAt: weighing.collected_at,
          supplierName: (weighing.suppliers as unknown as { name: string } | null)?.name ?? "—",
          collectorName: (weighing.collectors as unknown as { name: string } | null)?.name ?? "—",
          weightKg: Number(weighing.weight_kg),
          notes: weighing.notes,
        })),
      };
    },
  },
  "users.accounts": {
    moduleKey: "users",
    parse: parseNoParams,
    search: { columns: {
      active: { column: "active", mode: "equals" },
    } },
    async load({ supabase }, _params, search) {
      // access_roles is a small per-factory lookup used to label the page's
      // users; it is not the paginated set, so it stays a single fetch.
      let usersQuery = supabase
        .from("users")
        .select("id, name, email, username, role, access_role_id, active, created_at");
      usersQuery = search.apply(usersQuery);
      const [{ data, error }, { data: roles, error: rolesError }] = await Promise.all([
        applyListPage(usersQuery.order("created_at").order("id"), search.page),
        supabase.from("access_roles").select("id, name, base_role"),
      ]);
      if (error || rolesError) return { ok: false, error: friendlyError(error ?? rolesError) };
      const roleById = new Map((roles ?? []).map((role) => [role.id as string, role]));
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((user) => ({
          id: user.id,
          name: user.name,
          email: user.email,
          username: user.username,
          role: roleById.get(user.access_role_id as string)?.name ?? user.role,
          accessRoleId: user.access_role_id,
          baseRole: roleById.get(user.access_role_id as string)?.base_role ?? user.role,
          active: user.active !== false,
        })),
      };
    },
  },
  "users.roles": {
    moduleKey: "roles",
    parse: parseNoParams,
    search: { columns: { baseRole: { column: "base_role", mode: "equals" } } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("access_roles").select("id, key, name, base_role, system_role, active"));
      const { data, error } = await applyListPage(query.order("system_role", { ascending: false }).order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((role) => ({
          id: role.id,
          key: role.key,
          name: role.name,
          baseRole: role.base_role,
          systemRole: role.system_role,
          active: role.active,
        })),
      };
    },
  },
  "users.role-page-permissions": {
    moduleKey: "roles",
    parse: parseRoleParams,
    async load({ supabase, profile }, params) {
      const roleId = params.roleId as string;
      const { data: role, error: roleError } = await supabase
        .from("access_roles")
        .select("id, base_role")
        .eq("id", roleId)
        .maybeSingle();
      if (roleError) return { ok: false, error: friendlyError(roleError) };
      if (!role) return { ok: false, error: "Role not found." };
      const { data, error } = await supabase
        .from("role_page_permissions")
        .select("page_key, can_view, can_create, can_update, can_delete")
        .eq("role_id", roleId);
      if (error) return { ok: false, error: friendlyError(error) };
      const saved = new Map((data ?? []).map((permission) => [permission.page_key as string, permission]));
      return {
        ok: true,
        rows: PAGE_DEFINITIONS.filter(page => workspaceAllows(profile.workspace, page.moduleKey)).map((page) => {
          const permission = saved.get(page.key);
          const allowedActions = (["view", "create", "update", "delete"] as const)
            .filter((action) => roleMayPerformPageAction(role.base_role as Role, page, action));
          return {
            key: page.key,
            label: page.label,
            href: page.href,
            group: page.group,
            allowedActions,
            canView: permission ? Boolean(permission.can_view) : roleMayPerformPageAction(role.base_role as Role, page, "view"),
            canCreate: permission ? Boolean(permission.can_create) : roleMayPerformPageAction(role.base_role as Role, page, "create"),
            canUpdate: permission ? Boolean(permission.can_update) : roleMayPerformPageAction(role.base_role as Role, page, "update"),
            canDelete: permission ? Boolean(permission.can_delete) : roleMayPerformPageAction(role.base_role as Role, page, "delete"),
          };
        }),
      };
    },
  },
  "users.staff-directory": {
    moduleKey: "personal-settings",
    parse: parseNoParams,
    async load({ supabase }) {
      const { data, error } = await supabase.rpc("list_visible_staff_profiles");
      if (error) return { ok: false, error: friendlyError(error) };
      return {
        ok: true,
        rows: ((data ?? []) as {
          user_id: string;
          full_name: string;
          role: string;
          phone: string | null;
          job_title: string | null;
          department: string | null;
          employment_type: string | null;
        }[]).map((staff) => ({
          id: staff.user_id,
          fullName: staff.full_name,
          role: staff.role,
          phone: staff.phone,
          jobTitle: staff.job_title,
          department: staff.department,
          employmentType: staff.employment_type,
        })),
      };
    },
  },
  "payments.adjustments": {
    moduleKey: "payments",
    parse: parseNoParams,
    search: { columns: {
      occurredOn: { column: "occurred_on", mode: "equals" },
      supplierName: { column: "suppliers.name", mode: "contains", embed: "suppliers" },
      kind: { column: "kind", mode: "equals" },
    } },
    async load({ supabase }, _params, search) {
      // The old hard `.limit(50)` is replaced by real paging — the list can now
      // reach every adjustment instead of silently stopping at the newest 50.
      let query = supabase
        .from("supplier_adjustments")
        .select("id, kind, label, amount, percent, occurred_on, suppliers!inner(name)");
      query = search.apply(query);
      const { data, error } = await applyListPage(query.order("occurred_on", { ascending: false }).order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((adjustment) => ({
          id: adjustment.id,
          occurredOn: adjustment.occurred_on,
          supplierName: (adjustment.suppliers as unknown as { name: string } | null)?.name ?? "—",
          kind: adjustment.kind,
          label: adjustment.label,
          amount: adjustment.amount,
          percent: adjustment.percent,
        })),
      };
    },
  },
  "payments.tier-assignments": {
    moduleKey: "payments",
    parse: parseNoParams,
    search: { columns: {
      supplierName: { column: "name", mode: "contains" },
    } },
    async load({ supabase }, _params, search) {
      // Suppliers is the paginated set; tier assignments are then fetched only
      // for the supplier ids on this page rather than for the whole factory.
      let supplierQuery = supabase.from("suppliers").select("id, name, area").eq("active", true);
      supplierQuery = search.apply(supplierQuery);
      const { data: supplierData, error } = await applyListPage(supplierQuery.order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: suppliers, hasMore } = splitPage(supplierData ?? [], search.page.limit);
      const supplierIds = suppliers.map((supplier) => supplier.id as string);
      const { data: assignments, error: assignmentError } = supplierIds.length
        ? await supabase
            .from("supplier_tiers")
            .select("supplier_id, effective_from, source, quality_tiers(name)")
            .is("effective_to", null)
            .in("supplier_id", supplierIds)
        : { data: [], error: null };
      if (assignmentError) return { ok: false, error: friendlyError(assignmentError) };
      const current = new Map((assignments ?? []).map((assignment) => [assignment.supplier_id as string, assignment]));
      return {
        ok: true,
        hasMore,
        rows: suppliers.map((supplier) => {
          const assignment = current.get(supplier.id as string);
          return {
            id: supplier.id,
            supplierName: supplier.name,
            area: supplier.area,
            tierName: (assignment?.quality_tiers as unknown as { name: string } | null)?.name ?? null,
            effectiveFrom: (assignment?.effective_from as string | null | undefined) ?? null,
            source: (assignment?.source as string | null | undefined) ?? null,
          };
        }),
      };
    },
  },
  "payments.quality-tiers": {
    moduleKey: "payments",
    parse: parseNoParams,
    search: { columns: { active: { column: "active", mode: "equals" } } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("quality_tiers").select("id, name, bonus_kind, bonus_value, sort_order, active"));
      const { data, error } = await applyListPage(query.order("sort_order").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((tier) => ({
          id: tier.id,
          name: tier.name,
          bonusKind: tier.bonus_kind,
          bonusValue: tier.bonus_value,
          sortOrder: tier.sort_order,
          active: Boolean(tier.active),
        })),
      };
    },
  },
  "payments.base-rates": {
    moduleKey: "payments",
    parse: parseNoParams,
    search: { columns: { effectiveFrom: { column: "effective_from", mode: "equals" } } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("price_rates").select("id, price_per_kg, effective_from, effective_to").eq("grade", "GREEN_LEAF"));
      const { data, error } = await applyListPage(query.order("effective_from", { ascending: false }).order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((rate) => ({
          id: rate.id,
          pricePerKg: rate.price_per_kg,
          effectiveFrom: rate.effective_from,
          effectiveTo: rate.effective_to,
        })),
      };
    },
  },
  "payments.statements": {
    moduleKey: "payments",
    parse: parsePaymentPeriodParams,
    search: { columns: {
      supplierName: { column: "suppliers.name", mode: "contains", embed: "suppliers" },
      status: { column: "status", mode: "equals" },
    } },
    async load({ supabase }, params, search) {
      const year = params.year as number;
      const month = params.month as number;
      let query = supabase
        .from("payments")
        .select("id, total_kg, gross_amount, deduction_amount, total_amount, status, suppliers!inner(name)")
        .eq("period_year", year)
        .eq("period_month", month);
      query = search.apply(query);
      const { data, error } = await applyListPage(query.order("created_at").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((payment) => ({
          id: payment.id,
          supplierName: (payment.suppliers as unknown as { name: string } | null)?.name ?? "—",
          totalKg: Number(payment.total_kg),
          grossAmount: Number(payment.gross_amount),
          deductionAmount: Number(payment.deduction_amount),
          totalAmount: Number(payment.total_amount),
          status: payment.status,
        })),
      };
    },
  },
  "communications.sent-messages": {
    moduleKey: "messages",
    parse: parseNoParams,
    search: { columns: {
      recipient: { column: "suppliers.name", mode: "contains", embed: "suppliers" },
      sentAt: { column: "sent_at", mode: "day" },
    } },
    async load({ supabase }, _params, search) {
      // supplier_id is nullable here (a broadcast to all suppliers), so the
      // embed is only promoted to !inner while a recipient filter is active —
      // otherwise broadcasts would silently vanish from the list.
      const embeds = activeEmbeds(search.criteria, search.advancedQuery, search.columns);
      let query = supabase
        .from("supplier_messages")
        .select(embedSelect("id, title, body, supplier_id, sent_at, suppliers(name)", embeds));
      query = search.apply(query);
      const { data, error } = await applyListPage(query.order("sent_at", { ascending: false }).order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage((data ?? []) as unknown as Record<string, unknown>[], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((message) => ({
          id: message.id,
          title: message.title,
          body: message.body,
          supplierId: message.supplier_id,
          recipient: message.supplier_id
            ? (message.suppliers as unknown as { name: string } | null)?.name ?? "Supplier"
            : "All suppliers",
          sentAt: message.sent_at,
        })),
      };
    },
  },
  "communications.supplier-requests": {
    moduleKey: "requests",
    parse: parseNoParams,
    search: {
      columns: {
        supplierName: { column: "suppliers.name", mode: "contains", embed: "suppliers" },
        amount: { column: "amount", mode: "equals" },
        requestedAt: { column: "requested_at", mode: "day" },
        handedAt: { column: "handed_at", mode: "day" },
      },
      // Resolved from the request_types lookup after the rows load.
      computed: ["typeLabel"],
    },
    async load({ supabase }, _params, search) {
      const embeds = activeEmbeds(search.criteria, search.advancedQuery, search.columns);
      const [{ data: requests, error }, { data: types, error: typeError }] = await Promise.all([
        search.apply(supabase
          .from("supplier_requests")
          .select(embedSelect("id, supplier_id, type_key, amount, status, note, requested_at, handed_at, suppliers(name)", embeds)))
          .order("requested_at", { ascending: false }),
        supabase.from("request_types").select("key, label"),
      ]);
      if (error || typeError) return { ok: false, error: friendlyError(error ?? typeError) };
      const labels = new Map((types ?? []).map((type) => [type.key as string, type.label as string]));
      return {
        ok: true,
        // embedSelect builds the select at runtime, so the row shape is no
        // longer inferable from a literal.
        rows: ((requests ?? []) as unknown as Record<string, unknown>[]).map((request) => ({
          id: request.id,
          supplierId: request.supplier_id,
          supplierName: (request.suppliers as unknown as { name: string } | null)?.name ?? "—",
          typeKey: request.type_key,
          typeLabel: labels.get(request.type_key as string) ?? request.type_key,
          amount: request.amount,
          status: request.status,
          note: request.note,
          requestedAt: request.requested_at,
          handedAt: request.handed_at,
        })),
      };
    },
  },
  "leaf.suppliers": {
    moduleKey: "suppliers",
    parse: parseNoParams,
    search: { columns: {
      registrationNo: { column: "registration_no", mode: "equals" },
      active: { column: "active", mode: "equals" },
      lineNo: { column: "lines.line_no", mode: "contains", embed: "lines" },
    } },
    async load({ supabase, profile }, _params, search) {
      const query = search.apply(
        supabase
          .from("suppliers")
          .select(
            "id, registration_no, customer_no, name, phone, nic_number, area, address, land_size_acres, cultivated_area_acres, latitude, longitude, bank_account_no, bank_name, bank_parse_status, photo_path, bank_book_path, collector_id, line_id, active, collectors(name), lines(line_no)",
          ),
      );
      const { data, error } = await applyListPage(query.order("active", { ascending: false }).order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);

      // One batched signing call for the page's images; the bucket is private,
      // so a raw path is useless to the browser.
      const paths = page.flatMap((supplier) =>
        [supplier.photo_path, supplier.bank_book_path].filter((path): path is string => Boolean(path)),
      );
      const signed = new Map<string, string>();
      if (paths.length) {
        const { data: urls } = await storageFor(supabase, profile.factory_id).from("supplier-documents").createSignedUrls(paths, 60 * 60);
        for (const entry of urls ?? []) {
          if (entry.path && entry.signedUrl) signed.set(entry.path, entry.signedUrl);
        }
      }

      return {
        ok: true,
        hasMore,
        rows: page.map((supplier) => ({
          id: supplier.id,
          registrationNo: supplier.registration_no,
          customerNo: supplier.customer_no,
          name: supplier.name,
          area: supplier.area,
          address: supplier.address,
          phone: supplier.phone,
          nicNumber: supplier.nic_number,
          collectorId: supplier.collector_id,
          collectorName: (supplier.collectors as unknown as { name: string } | null)?.name ?? "—",
          lineId: supplier.line_id,
          lineNo: (supplier.lines as unknown as { line_no: string } | null)?.line_no ?? "—",
          landSizeAcres: supplier.land_size_acres,
          cultivatedAreaAcres: supplier.cultivated_area_acres,
          latitude: supplier.latitude,
          longitude: supplier.longitude,
          bankAccountNo: supplier.bank_account_no,
          bankName: supplier.bank_name,
          bankParseStatus: supplier.bank_parse_status,
          photoUrl: supplier.photo_path ? signed.get(supplier.photo_path) ?? null : null,
          bankBookUrl: supplier.bank_book_path ? signed.get(supplier.bank_book_path) ?? null : null,
          active: Boolean(supplier.active),
        })),
      };
    },
  },
  "leaf.collectors": {
    moduleKey: "collectors",
    parse: parseNoParams,
    search: { columns: {
      active: { column: "active", mode: "equals" },
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("collectors").select("id, name, phone, nic_number, area, active"));
      const { data, error } = await applyListPage(query.order("active", { ascending: false }).order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((collector) => ({
          id: collector.id,
          name: collector.name,
          area: collector.area,
          phone: collector.phone,
          nicNumber: collector.nic_number,
          active: Boolean(collector.active),
        })),
      };
    },
  },
  "users.devices": {
    moduleKey: "user-devices",
    parse: parseNoParams,
    async load({ supabase }) {
      const { data, error } = await supabase
        .from("user_devices")
        .select("id, user_id, device_id, platform, model, app_version, last_seen_at, created_at, users(name, role)")
        .is("revoked_at", null)
        .order("last_seen_at", { ascending: false, nullsFirst: false });
      if (error) return { ok: false, error: friendlyError(error) };
      return {
        ok: true,
        rows: (data ?? []).map((device) => {
          const user = device.users as unknown as { name: string; role: string } | null;
          return {
            id: device.id,
            userId: device.user_id,
            userName: user?.name ?? "—",
            role: user?.role ?? "—",
            deviceId: device.device_id,
            platform: device.platform,
            model: device.model,
            appVersion: device.app_version,
            lastSeenAt: device.last_seen_at,
            createdAt: device.created_at,
          };
        }),
      };
    },
  },
  "leaf.vehicles": {
    moduleKey: "vehicles",
    parse: parseNoParams,
    search: { columns: {
      active: { column: "active", mode: "equals" },
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("vehicles").select("id, vehicle_no, make_model, capacity_kg, active"));
      const { data, error } = await applyListPage(query.order("active", { ascending: false }).order("vehicle_no").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((vehicle) => ({
          id: vehicle.id,
          vehicleNo: vehicle.vehicle_no,
          makeModel: vehicle.make_model,
          capacityKg: vehicle.capacity_kg,
          active: Boolean(vehicle.active),
        })),
      };
    },
  },
  "leaf.drivers": {
    moduleKey: "drivers",
    parse: parseNoParams,
    search: { columns: {
      active: { column: "active", mode: "equals" },
      userId: { column: "users.username", mode: "contains", embed: "users" },
    } },
    async load({ supabase }, _params, search) {
      const inner = activeEmbeds(search.criteria, search.advancedQuery, search.columns).has("users") ? "!inner" : "";
      const query = search.apply(supabase.from("drivers").select(`id, user_id, name, phone, nic_number, licence_no, active, users!drivers_user_id_users_id_fk${inner}(name, username)`));
      const { data, error } = await applyListPage(query.order("active", { ascending: false }).order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: page.map((driver) => ({
          id: driver.id,
          userId: driver.user_id ?? null,
          userLabel: (driver.users as unknown as { username: string | null; name: string } | null)?.username ?? (driver.users as unknown as { name: string } | null)?.name ?? null,
          name: (driver.users as unknown as { name: string } | null)?.name ?? driver.name,
          phone: driver.phone,
          nicNumber: driver.nic_number,
          licenceNo: driver.licence_no,
          active: Boolean(driver.active),
        })),
      };
    },
  },
  "leaf.lines": {
    moduleKey: "lines",
    parse: parseNoParams,
    search: { columns: {
      active: { column: "active", mode: "equals" },
      vehicleNo: { column: "vehicles.vehicle_no", mode: "contains", embed: "vehicles" },
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(
        supabase.from("lines").select("id, line_no, name, vehicle_id, active, vehicles(vehicle_no), line_drivers(drivers(name))"),
      );
      const { data, error } = await applyListPage(query.order("active", { ascending: false }).order("line_no").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: page, hasMore } = splitPage(data ?? [], search.page.limit);

      const lineIds = page.map((line) => line.id as string);
      const counts = new Map<string, number>();
      if (lineIds.length) {
        const { data: customers, error: countError } = await supabase
          .from("suppliers")
          .select("line_id")
          .in("line_id", lineIds);
        if (countError) return { ok: false, error: friendlyError(countError) };
        for (const row of customers ?? []) {
          const lineId = row.line_id as string;
          counts.set(lineId, (counts.get(lineId) ?? 0) + 1);
        }
      }

      return {
        ok: true,
        hasMore,
        rows: page.map((line) => ({
          id: line.id,
          lineNo: line.line_no,
          name: line.name,
          vehicleId: line.vehicle_id,
          vehicleNo: (line.vehicles as unknown as { vehicle_no: string } | null)?.vehicle_no ?? "—",
          driverNames:
            (line.line_drivers as unknown as { drivers: { name: string } | null }[] | null)
              ?.map((link) => link.drivers?.name)
              .filter(Boolean)
              .join(", ") || "—",
          customerCount: counts.get(line.id as string) ?? 0,
          active: Boolean(line.active),
        })),
      };
    },
  },
  "leaf.line-drivers": {
    moduleKey: "lines",
    parse: parseLineParams,
    async load({ supabase }, params) {
      const { data, error } = await supabase
        .from("line_drivers")
        .select("id, driver_id, drivers(name, phone, licence_no)")
        .eq("line_id", params.lineId as string);
      if (error) return { ok: false, error: friendlyError(error) };
      return {
        ok: true,
        rows: (data ?? []).map((link) => {
          const driver = link.drivers as unknown as { name: string; phone: string | null; licence_no: string | null } | null;
          return {
            id: link.id,
            driverId: link.driver_id,
            driverName: driver?.name ?? "—",
            phone: driver?.phone ?? null,
            licenceNo: driver?.licence_no ?? null,
          };
        }),
      };
    },
  },
  "auction.brokers": {
    moduleKey: "auction",
    sharedFlows: ["auction-registry", "auction-dispatch-detail"],
    parse: parseNoParams,
    search: { columns: {
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("brokers").select("id, name, vat_no, address"));
      const { data, error } = await applyListPage(query.order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows, hasMore } = splitPage(data ?? [], search.page.limit);
      return { ok: true, rows, hasMore };
    },
  },
  "auction.dispatches": {
    moduleKey: "auction",
    sharedFlows: ["auction-sales", "auction-dispatch-detail", "auction-invoice-overview", "auction-sale-detail"],
    parse: parseNoParams,
    search: {
      columns: {
        // The rail labels this column "broker" but the value lives on the
        // embedded row, so it needs an explicit mapping (and !inner while a
        // broker filter is active) rather than the snake_case convention.
        broker: { column: "brokers.name", mode: "contains", embed: "brokers" },
        // `date` columns — ilike would error on them.
        dispatch_date: { column: "dispatch_date", mode: "equals" },
        sale_date: { column: "sale_date", mode: "equals" },
      },
      // Both are re-formatted for display (formatFourDigitNo/formatSaleNo), so
      // what the user searches never matches the stored composite value —
      // these stay a row-level match against the formatted output.
      computed: ["sale_no", "target_sale_no"],
    },
    async load({ supabase }, _params, search) {
      const embeds = activeEmbeds(search.criteria, search.advancedQuery, search.columns);
      const [{ data: sales, error }, { data: marks, error: markError }, { data: bundles, error: bundleError }] = await Promise.all([
        search.apply(
          supabase
            .from("auction_sales")
            .select(embedSelect("id, sale_no, target_sale_no, dispatch_date, sale_date, prompt_date, status, broker_id, selling_mark_id, broker_lorry_no, driver_name, transporter, bundled_dispatch_id, entry_source, created_date, brokers(name)", embeds))
            .eq("sale_kind", "dispatch"),
        ).order("created_at", { ascending: false }),
        supabase.from("marks").select("id, code, name").order("code"),
        supabase.from("auction_bundled_dispatches").select("id, dispatch_no"),
      ]);
      if (error || markError || bundleError) return { ok: false, error: friendlyError(error ?? markError ?? bundleError) };
      const markById = new Map((marks ?? []).map((mark) => [mark.id as string, `${mark.code as string}${mark.name ? ` — ${mark.name as string}` : ""}`]));
      const bundleNoById = new Map((bundles ?? []).map((bundle) => [bundle.id as string, formatFourDigitNo(bundle.dispatch_no as string)]));
      return {
        ok: true,
        // embedSelect builds the select string at runtime, so PostgREST can no
        // longer infer the row shape from a literal — same cast the other
        // embed-aware loaders use.
        rows: ((sales ?? []) as unknown as Record<string, unknown>[]).map((sale) => ({
          id: sale.id as string,
          sale_no: formatFourDigitNo(sale.sale_no as string),
          target_sale_no: formatSaleNo((sale as { target_sale_no?: string }).target_sale_no),
          dispatch_date: (sale as { dispatch_date?: string | null }).dispatch_date ?? null,
          sale_date: (sale.sale_date as string | null | undefined) ?? null,
          prompt_date: (sale.prompt_date as string | null | undefined) ?? null,
          status: sale.status as string,
          selling_mark: markById.get((sale as { selling_mark_id?: string | null }).selling_mark_id ?? "") ?? null,
          // Ids as well as labels: the "new dispatch invoice" form seeds itself
          // from the last one entered, and a picker needs the id, not the name.
          broker_id: (sale as { broker_id?: string | null }).broker_id ?? null,
          selling_mark_id: (sale as { selling_mark_id?: string | null }).selling_mark_id ?? null,
          broker_lorry_no: (sale as { broker_lorry_no?: string | null }).broker_lorry_no ?? null,
          driver_name: (sale as { driver_name?: string | null }).driver_name ?? null,
          transporter: (sale as { transporter?: string | null }).transporter ?? null,
          bundle_dispatch_no: bundleNoById.get((sale as { bundled_dispatch_id?: string | null }).bundled_dispatch_id ?? "") ?? null,
          entry_source: (sale as { entry_source?: string | null }).entry_source ?? null,
          created_date: (sale as { created_date?: string | null }).created_date ?? null,
          brokers: (sale.brokers as unknown as { name: string } | null) ?? null,
        })),
      };
    },
  },
  "auction.physical-dispatches": {
    moduleKey: "auction",
    sharedFlows: ["auction-bundled-dispatch-details", "auction-sales"],
    parse: parseNoParams,
    search: {
      columns: {
        // Both are `date` columns — ilike would error on them.
        dispatchDateFrom: { column: "dispatch_date_from", mode: "equals" },
        dispatchDateTo: { column: "dispatch_date_to", mode: "equals" },
        createdDate: { column: "created_date", mode: "equals" },
      },
      // Derived from the count of joined invoice rows; no column to filter on.
      computed: ["invoiceCount"],
    },
    async load({ supabase }, _params, search) {
      let query = supabase
        .from("auction_bundled_dispatches")
        .select("id, dispatch_no, dispatch_date_from, dispatch_date_to, warehouse, target_sale_no, status, created_date, auction_bundled_dispatch_invoices(id)");
      query = search.apply(query);
      const { data, error } = await applyListPage(
        query.order("dispatch_date_from", { ascending: false }).order("dispatch_no", { ascending: false }).order("id"),
        search.page,
      );
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows: pageRows, hasMore } = splitPage((data ?? []) as unknown as {
        id: string;
        dispatch_no: string;
        dispatch_date_from: string;
        dispatch_date_to: string;
        warehouse: string;
        target_sale_no: string | null;
        status: string;
        created_date: string | null;
        auction_bundled_dispatch_invoices: { id: string }[] | null;
      }[], search.page.limit);
      return {
        ok: true,
        hasMore,
        rows: pageRows.map((dispatch) => ({
          id: dispatch.id,
          dispatchNo: formatFourDigitNo(dispatch.dispatch_no),
          dispatchDateFrom: dispatch.dispatch_date_from,
          dispatchDateTo: dispatch.dispatch_date_to,
          warehouse: dispatch.warehouse,
          targetSaleNo: dispatch.target_sale_no,
          invoiceCount: dispatch.auction_bundled_dispatch_invoices?.length ?? 0,
          status: dispatch.status,
          createdDate: dispatch.created_date ?? null,
        })),
      };
    },
  },
  // A "sale" is a virtual grouping over auction_sales.target_sale_no (or its
  // own sale_no before assignment), not a real table — so this stays a plain
  // JS aggregation rather than a `search`-config'd SQL query like the
  // dispatches resource above. It's still registry-backed (not a local/scope
  // list), so it gets the same real, persisted, role-locked search enforcement
  // as every other rail: the generic `filterRowsByCriteria` fallback in
  // `loadListResource` below matches criteria keys straight against these
  // rows' own fields, and every applySearch re-executes this loader instead
  // of only filtering whatever rows were fetched once at initial render.
  "auction.sales-side-list": {
    moduleKey: "auction",
    sharedFlows: ["auction-sale-detail", "auction-sales"],
    parse: parseNoParams,
    async load({ supabase }) {
      const [{ data: dispatches, error: dispatchError }, { data: lots, error: lotError }] = await Promise.all([
        supabase
          .from("auction_sales")
          .select("id, sale_no, target_sale_no, sale_date, status, entry_source, brokers(name)")
          .eq("sale_kind", "dispatch"),
        supabase
          .from("auction_lots")
          .select("id, sale_id, provisional_sale_no, final_sale_no"),
      ]);
      if (dispatchError || lotError) return { ok: false, error: friendlyError(dispatchError ?? lotError) };

      type DispatchRow = { id: string; sale_no: string; target_sale_no: string | null; sale_date: string | null; status: string; entry_source: string | null; brokers: { name: string } | null };
      type LotRow = { id: string; sale_id: string; provisional_sale_no: string | null; final_sale_no: string | null };
      const dispatchRows = (dispatches ?? []) as unknown as DispatchRow[];
      const lotRows = (lots ?? []) as unknown as LotRow[];
      const dispatchById = new Map(dispatchRows.map((dispatch) => [dispatch.id, dispatch]));

      const summaries = new Map<string, {
        saleNo: string;
        dispatchNos: Map<string, string>;
        brokers: Set<string>;
        saleDate: string | null;
        statuses: Set<string>;
        entrySources: Set<string>;
      }>();
      function addSummary(key: string, dispatch: DispatchRow) {
        const current = summaries.get(key) ?? {
          saleNo: key,
          dispatchNos: new Map<string, string>(),
          brokers: new Set<string>(),
          saleDate: dispatch.sale_date,
          statuses: new Set<string>(),
          entrySources: new Set<string>(),
        };
        current.dispatchNos.set(dispatch.id, formatFourDigitNo(dispatch.sale_no));
        if (dispatch.brokers?.name) current.brokers.add(dispatch.brokers.name);
        current.saleDate ??= dispatch.sale_date;
        current.statuses.add(stateBucket(dispatch.status).label);
        current.entrySources.add(dispatch.entry_source ?? "");
        summaries.set(key, current);
      }
      for (const dispatch of dispatchRows) {
        const key = formatSaleNo(saleNoKey(dispatch.target_sale_no || dispatch.sale_no));
        if (key) addSummary(key, dispatch);
      }
      for (const lot of lotRows) {
        const dispatch = dispatchById.get(lot.sale_id);
        const key = formatSaleNo(saleNoKey(lot.final_sale_no || lot.provisional_sale_no));
        if (dispatch && key) addSummary(key, dispatch);
      }

      return {
        ok: true,
        rows: [...summaries.values()]
          .sort((a, b) => b.saleNo.localeCompare(a.saleNo, undefined, { numeric: true }))
          .map((sale) => ({
            saleNo: sale.saleNo,
            dispatchNos: [...sale.dispatchNos.values()],
            brokers: [...sale.brokers].sort((a, b) => a.localeCompare(b)),
            saleDate: sale.saleDate,
            statuses: [...sale.statuses].sort((a, b) => a.localeCompare(b)),
            // The sale exists only to hold re-prints: every dispatch invoice under
            // it was opened by the re-print register, never dispatched.
            reprintRegister: [...sale.entrySources].every((source) => source === "reprint-register"),
          })),
      };
    },
  },
  // Every staged/confirmed doc_imports row, factory-wide — the Document
  // Details page's side rail. "Active" is derived per (doc type, broker) via
  // the same helper the per-sale Documents tab uses, so the two never drift.
  "auction.documents-side-list": {
    moduleKey: "auction",
    sharedFlows: ["auction-documents", "auction-sale-detail"],
    parse: parseNoParams,
    async load({ supabase }) {
      const [{ data: docs, error: docsError }, { data: dispatches, error: dispatchError }] = await Promise.all([
        supabase
          .from("doc_imports")
          .select("id, doc_type, source_filename, status, parsed_at, confirmed_at, sale_id, parsed_json")
          .order("parsed_at", { ascending: false }),
        supabase
          .from("auction_sales")
          .select("id, sale_no, target_sale_no, broker_id, brokers(name)")
          .eq("sale_kind", "dispatch"),
      ]);
      if (docsError || dispatchError) return { ok: false, error: friendlyError(docsError ?? dispatchError) };

      type DocRow = {
        id: string;
        doc_type: AuctionDocType;
        source_filename: string | null;
        status: "parsed" | "reviewed" | "confirmed" | "rejected";
        parsed_at: string | null;
        confirmed_at: string | null;
        sale_id: string | null;
        parsed_json: unknown;
      };
      type DispatchRow = { id: string; sale_no: string; target_sale_no: string | null; broker_id: string | null; brokers: { name: string } | null };
      const docRows = (docs ?? []) as unknown as DocRow[];
      const dispatchRows = (dispatches ?? []) as unknown as DispatchRow[];
      const dispatchById = new Map(dispatchRows.map((dispatch) => [dispatch.id, dispatch]));

      const activeIds = computeActiveDocumentIds(docRows, (doc) => {
        const dispatch = doc.sale_id ? dispatchById.get(doc.sale_id) : undefined;
        return dispatch?.broker_id ?? doc.sale_id ?? "";
      });

      return {
        ok: true,
        rows: docRows.map((doc) => {
          const dispatch = doc.sale_id ? dispatchById.get(doc.sale_id) : undefined;
          const { status, label } = docStatus(doc);
          return {
            id: doc.id,
            docType: doc.doc_type,
            docTypeLabel: DOC_TYPE_LABELS[doc.doc_type],
            filename: doc.source_filename ?? "document.pdf",
            broker: dispatch?.brokers?.name ?? "—",
            saleNo: formatSaleNo(saleNoKey(dispatch?.target_sale_no || dispatch?.sale_no)) || "—",
            status,
            statusLabel: label,
            active: activeIds.has(doc.id),
            uploadedAt: doc.parsed_at,
          };
        }),
      };
    },
  },
  "auction.eligible-broker-invoices": {
    moduleKey: "auction",
    sharedFlows: ["auction-bundled-dispatch-details"],
    parse: parseNoParams,
    async load({ supabase }) {
      const { data, error } = await supabase
        .from("auction_sales")
        .select("id, sale_no, dispatch_date, status, brokers(name), auction_lots(id)")
        .eq("sale_kind", "dispatch")
        .is("bundled_dispatch_id", null)
        .order("dispatch_date", { ascending: false })
        .order("sale_no", { ascending: false });
      if (error) return { ok: false, error: friendlyError(error) };

      return {
        ok: true,
        rows: (data ?? []).map((invoice) => ({
          id: invoice.id as string,
          invoiceNo: formatFourDigitNo(invoice.sale_no as string),
          broker: (invoice.brokers as unknown as { name?: string } | null)?.name ?? "—",
          invoiceDate: String(invoice.dispatch_date ?? "").slice(0, 10),
          status: invoice.status as string,
          lotCount: (invoice.auction_lots as unknown as { id: string }[] | null)?.length ?? 0,
        })),
      };
    },
  },
  "auction.dispatch-lots": {
    moduleKey: "auction",
    sharedFlows: ["auction-invoice-overview", "auction-dispatch-detail", "auction-bundled-dispatch-details"],
    parse: parseSaleParams,
    async load({ supabase, profile }, params) {
      const saleId = params.saleId as string;
      const { data: brokerInvoice, error: brokerInvoiceError } = await supabase
        .from("auction_sales")
        .select("id, broker_id, sale_no, target_sale_no")
        .eq("id", saleId)
        .eq("factory_id", profile.factory_id)
        .eq("sale_kind", "dispatch")
        .maybeSingle();
      if (brokerInvoiceError) return { ok: false, error: friendlyError(brokerInvoiceError) };
      if (!brokerInvoice) return { ok: false, error: "Dispatch invoice not found." };

      const [{ data: lots, error: lotError }, { data: thresholds, error: thresholdError }] = await Promise.all([
        supabase
          // Only the rows belonging to the sale this dispatch invoice targets:
          // a re-printed invoice keeps a row here for every sale it reached.
          .from("auction_lot_sales_current")
          .select(`id, sale_id, invoice_no, provisional_sale_no, final_sale_no, lot_no, grade, bags, kg_per_bag, sample_allowance, net_wt, mf_date, bag_type, chest_type, chest_numbers, moisture_level, state, ${LOT_FLAG_SELECT}, lot_source, reprint_source_lot_id, skipped_source_lot_id, marks(code, name), lot_invoices(invoice_no)`)
          .eq("sale_id", saleId)
          .eq("factory_id", profile.factory_id)
          .order("invoice_no"),
        supabase
          .from("broker_grade_thresholds")
          .select("min_net_kg, applies, auction_grades(code)")
          .eq("broker_id", brokerInvoice.broker_id as string)
          .eq("factory_id", profile.factory_id),
      ]);
      if (lotError || thresholdError) return { ok: false, error: friendlyError(lotError ?? thresholdError) };

      // Broker + sale, not this invoice: the same broker can hold several
      // invoices in one sale, and its contract settles them together. One
      // answer serves every lot here, since they share both.
      const invoiceSaleNo = (brokerInvoice.target_sale_no as string | null) || (brokerInvoice.sale_no as string | null);
      const { data: advancedForBroker } = await supabase
        .from("auction_lots")
        .select("id, state, auction_sales!inner(broker_id, sale_no, target_sale_no)")
        .eq("factory_id", profile.factory_id)
        .in("state", ["valued", "sold"])
        .eq("auction_sales.broker_id", brokerInvoice.broker_id as string);
      const wantedGroup = brokerSaleKey(brokerInvoice.broker_id as string | null, invoiceSaleNo);
      const inWantedGroup = ((advancedForBroker ?? []) as unknown as {
        state: string | null;
        auction_sales: { broker_id: string | null; sale_no: string | null; target_sale_no: string | null } | null;
      }[]).filter((lot) =>
        brokerSaleKey(lot.auction_sales?.broker_id, lot.auction_sales?.target_sale_no ?? lot.auction_sales?.sale_no) === wantedGroup,
      );
      const anySoldHere = inWantedGroup.some((lot) => lot.state === "sold");
      // The same question one rung lower: has a valuation landed for this
      // broker's sale at all? Anything still `acknowledged` once it has was
      // left out of it.
      const anyValuedHere = inWantedGroup.length > 0;

      const thresholdByGrade = new Map<string, { minNetKg: number; applies: boolean }>();
      for (const threshold of (thresholds ?? []) as unknown as {
        min_net_kg: string | number;
        applies: boolean;
        auction_grades: { code: string }[] | { code: string } | null;
      }[]) {
        const grade = Array.isArray(threshold.auction_grades) ? threshold.auction_grades[0] : threshold.auction_grades;
        if (grade?.code) {
          thresholdByGrade.set(grade.code, {
            minNetKg: Number(threshold.min_net_kg),
            applies: Boolean(threshold.applies),
          });
        }
      }

      return {
        ok: true,
        rows: ((lots ?? []) as unknown as RefreshDispatchLotRow[]).map((lot) => {
          const threshold = thresholdByGrade.get(lot.grade ?? "");
          return {
            id: lot.id,
            invoice_no: formatFourDigitNo(lot.invoice_no) || null,
            provisional_sale_no: formatSaleNo(lot.provisional_sale_no) || null,
            final_sale_no: formatSaleNo(lot.final_sale_no) || null,
            lot_no: formatFourDigitNo(lot.lot_no) || null,
            grade: lot.grade,
            bags: lot.bags,
            kg_per_bag: lot.kg_per_bag == null ? null : Number(lot.kg_per_bag),
            sample_allowance: lot.sample_allowance == null ? null : Number(lot.sample_allowance),
            net_wt: lot.net_wt == null ? null : Number(lot.net_wt),
            mf_date: lot.mf_date ?? null,
            bag_type: lot.bag_type ?? null,
            chest_type: lot.chest_type ?? null,
            chest_numbers: lot.chest_numbers ?? null,
            moisture_level: lot.moisture_level == null ? null : Number(lot.moisture_level),
            state: lot.state,
            shutout: Boolean(lot.shutout),
            shutout_reason: lot.shutout_reason ?? null,
            unsold: isUnsoldLot(lot, anySoldHere),
            reprint: isReprintRow(lot),
            withdrawn: Boolean(lot.withdrawn),
            not_valued: isNotValuedLot(lot, anyValuedHere),
            missing: Boolean(lot.missing),
            settled: Boolean(lot.settled),
            lot_source: lot.lot_source,
            reprint_target_sale_id: null,
            reprint_target_label: null,
            threshold_min_net_kg: threshold?.minNetKg ?? null,
            threshold_applies: threshold?.applies ?? false,
            marks: lot.marks,
            lot_invoices: (lot.lot_invoices ?? []).map((invoice) => ({
              invoice_no: formatFourDigitNo(invoice.invoice_no),
            })),
          };
        }),
      };
    },
  },
  "auction.reprint-overview": {
    moduleKey: "auction",
    sharedFlows: ["auction-reprints"],
    parse: parseNoParams,
    async load({ supabase }) {
      const { data, error } = await supabase
        .from("auction_lots")
        .select(
          `id, sale_id, invoice_no, lot_no, grade, bags, kg_per_bag, sample_allowance, net_wt, state, ${LOT_FLAG_SELECT}, lot_source, reprint_source_lot_id, skipped_source_lot_id, provisional_sale_no, final_sale_no, created_at, ` +
            "lot_invoices(invoice_no), sale_lines(net_wt, price_per_kg), " +
            "auction_sales(id, sale_no, target_sale_no, dispatch_date, sale_date, entry_source, brokers(name))",
        )
        // A genuine re-print always carries `unsold` or `reprint`. The
        // source-link arm is the pre-flag fallback; a skipped sale links
        // through `skipped_source_lot_id` and so never reaches this page.
        .or("unsold.is.true,reprint.is.true,reprint_source_lot_id.not.is.null")
        .order("created_at");
      if (error) return { ok: false, error: friendlyError(error) };
      return { ok: true, rows: reprintOverviewRows((data ?? []) as unknown as RefreshReprintLot[]) };
    },
  },
  // Every lot invoice in the factory, joined to its dispatch invoice so the
  // overview can show and filter on broker-invoice attributes. The lot's own
  // mark and the dispatch invoice's selling mark are separate embeds — the two
  // reach `marks` through different foreign keys (auction_lots.mark_id and
  // auction_sales.selling_mark_id) and are not interchangeable.
  "auction.dispatch-bags": {
    moduleKey: "auction",
    sharedFlows: ["auction-bundled-dispatch-details"],
    parse: (input) => parseTwoUuidListParams(input, "dispatchId", "lotId"),
    async load({ supabase, profile }, params) {
      await requirePageAccess("auction-dispatch-lot-detail");
      const dispatchId = params.dispatchId as string;
      const lotId = params.lotId as string;
      const { data: lot, error: lotError } = await supabase.from("auction_lots")
        .select("id, auction_sales!inner(bundled_dispatch_id, sale_kind)")
        .eq("id", lotId)
        .eq("factory_id", profile.factory_id)
        .is("reprint_source_lot_id", null)
        .is("skipped_source_lot_id", null)
        .eq("auction_sales.bundled_dispatch_id", dispatchId)
        .eq("auction_sales.sale_kind", "dispatch")
        .maybeSingle();
      if (lotError) return { ok: false, error: friendlyError(lotError) };
      if (!lot) return { ok: false, error: "Lot is not part of this dispatch." };
      const { data: check, error: checkError } = await supabase.from("auction_dispatch_lot_checks")
        .select("id, grade, target_grams, under_tolerance_grams, over_tolerance_grams")
        .eq("dispatch_id", dispatchId)
        .eq("lot_id", lotId)
        .maybeSingle();
      if (checkError) return { ok: false, error: friendlyError(checkError) };
      if (!check) return { ok: true, rows: [] };
      const { data: bags, error: bagsError } = await supabase.from("auction_dispatch_bags")
        .select("id, bag_number, measured_grams, confirmed_at")
        .eq("dispatch_id", dispatchId)
        .eq("check_id", check.id as string)
        .order("bag_number");
      if (bagsError) return { ok: false, error: friendlyError(bagsError) };
      return { ok: true, rows: (bags ?? []).map((bag) => ({
        id: bag.id as string,
        dispatchId,
        lotId,
        checkId: check.id as string,
        bagNumber: bag.bag_number as number,
        grade: check.grade as string,
        targetGrams: check.target_grams as number,
        underToleranceGrams: check.under_tolerance_grams as number,
        overToleranceGrams: check.over_tolerance_grams as number,
        measuredGrams: bag.measured_grams as number | null,
        confirmedAt: bag.confirmed_at as string | null,
      })) };
    },
  },
  "auction.dispatch-progress": {
    moduleKey: "auction",
    sharedFlows: ["auction-bundled-dispatch-details"],
    parse: (input) => parseUuidListParams(input, "dispatchId"),
    async load({ supabase, profile }, params) {
      await requirePageAccess("auction-dispatch-lot-detail");
      const dispatchId = params.dispatchId as string;
      const { data: dispatch, error: dispatchError } = await supabase.from("auction_bundled_dispatches")
        .select("id, bag_check_mode, status, dispatched_at")
        .eq("factory_id", profile.factory_id).eq("id", dispatchId).maybeSingle();
      if (dispatchError) return { ok: false, error: friendlyError(dispatchError) };
      if (!dispatch) return { ok: false, error: "Dispatch not found." };
      const { data: checks, error: checksError } = await supabase.from("auction_dispatch_lot_checks")
        .select("id, expected_bags, completed_at")
        .eq("factory_id", profile.factory_id).eq("dispatch_id", dispatchId);
      if (checksError) return { ok: false, error: friendlyError(checksError) };
      const { data: bags, error: bagsError } = await supabase.from("auction_dispatch_bags")
        .select("confirmed_at")
        .eq("factory_id", profile.factory_id).eq("dispatch_id", dispatchId);
      if (bagsError) return { ok: false, error: friendlyError(bagsError) };
      return { ok: true, rows: [{
        id: dispatch.id as string,
        mode: dispatch.bag_check_mode as "legacy" | "controlled",
        status: dispatch.status as string,
        dispatchedAt: dispatch.dispatched_at as string | null,
        expectedLots: checks?.length ?? 0,
        completedLots: (checks ?? []).filter((check) => check.completed_at).length,
        expectedBags: (checks ?? []).reduce((sum, check) => sum + Number(check.expected_bags), 0),
        confirmedBags: (bags ?? []).filter((bag) => bag.confirmed_at).length,
      }] };
    },
  },
  "auction.invoice-overview": {
    moduleKey: "auction",
    sharedFlows: params => params.dispatchId ? ["auction-invoice-overview", "auction-bundled-dispatch-details"] : ["auction-invoice-overview"],
    parse: parseOptionalDispatchParams,
    async load({ supabase }, params) {
      // Every row, including the earlier-sale rows of a re-printed invoice —
      // "active" below is what marks the latest one.
      const { data, error } = await supabase
        .from("auction_lot_sales")
        .select(
          `id, sale_id, invoice_no, lot_no, grade, bags, kg_per_bag, gross_wt, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, state, ${LOT_FLAG_SELECT}, reprint_source_lot_id, skipped_source_lot_id, created_at, assigned_sale_no, dispatch_sale_no, ` +
            "marks(code, name), lot_invoices(invoice_no), " +
            "auction_sales(id, sale_no, target_sale_no, dispatch_date, sale_date, status, broker_id, bundled_dispatch_id, brokers(name), marks(code, name))",
        )
        .order("created_at", { ascending: false });
      if (error) return { ok: false, error: friendlyError(error) };
      const markLabel = (mark: { code: string; name: string | null } | null) =>
        mark ? `${mark.code}${mark.name ? ` — ${mark.name}` : ""}` : null;
      const lots = (data ?? []) as unknown as RefreshInvoiceOverviewLot[];
      // Which broker sold something in which sale — the proof that anything
      // still `valued` for that broker in that sale was offered and not bought.
      // Keyed on the sale the lot is ASSIGNED to: a lot carried into a later
      // sale keeps its dispatch invoice, whose own sale already sold.
      const saleNoOfLot = (lot: RefreshInvoiceOverviewLot) =>
        lot.assigned_sale_no ?? lot.auction_sales?.target_sale_no ?? lot.auction_sales?.sale_no ?? null;
      const groupOfLot = (lot: RefreshInvoiceOverviewLot) =>
        brokerSaleKey(lot.auction_sales?.broker_id, saleNoOfLot(lot));
      const soldGroups = soldBrokerSaleKeys(lots.map((lot) => ({
        state: lot.state,
        brokerId: lot.auction_sales?.broker_id ?? null,
        saleNo: saleNoOfLot(lot),
      })));

      // The LATEST sale each invoice reached. An invoice appears once per sale
      // it has been through — a re-print or a skipped sale leaves the earlier
      // rows behind as history — so "active" is simply the row with the highest
      // sale number for that invoice. Keyed on the lot's own stored number
      // (four-digit padded, prefix intact: the index cycle is part of an
      // invoice's identity), not the displayed string, which can be a
      // comma-joined list of aliases. Same sale number twice means both rows
      // are current, which is what an operator would expect to see.
      const saleRank = (lot: RefreshInvoiceOverviewLot) =>
        Number(saleNoKey(lot.auction_sales?.target_sale_no ?? lot.auction_sales?.sale_no)) || 0;
      const latestSaleByInvoice = new Map<string, number>();
      for (const lot of lots) {
        const key = formatFourDigitNo(lot.invoice_no);
        if (!key) continue;
        latestSaleByInvoice.set(key, Math.max(latestSaleByInvoice.get(key) ?? 0, saleRank(lot)));
      }

      // "Next sale" is the sale a re-printed lot rolls into. Nothing records it
      // on the lot itself — the link is the child lot created in the next
      // dispatch invoice, pointing back via reprint_source_lot_id. Every lot in
      // the factory is already in this result, so the forward link is resolved
      // here rather than with a second query.
      const nextSaleByParent = new Map<string, string>();
      for (const child of lots) {
        const parentId = sourceLotId(child);
        if (!parentId) continue;
        const childSaleNo = formatSaleNo(child.auction_sales?.target_sale_no ?? null);
        if (childSaleNo) nextSaleByParent.set(parentId, childSaleNo);
      }
      const lotById = new Map(lots.map((lot) => [lot.id, lot]));

      // Scoped LAST, never in the query: `unsold`, `activeInvoice` and the
      // previous/next sale links are all answered against every lot in the
      // factory, and narrowing the query first would quietly change what they
      // say about the rows that remain.
      const dispatchId = params.dispatchId as string | undefined;
      const scoped = dispatchId
        ? lots.filter((lot) =>
            lot.auction_sales?.bundled_dispatch_id === dispatchId
            && saleNoMatches(lot.assigned_sale_no, lot.dispatch_sale_no))
        : lots;

      return {
        ok: true,
        rows: scoped.map((lot) => {
          const invoice = lot.auction_sales;
          // gross_wt is not populated on current data, so fall back to the
          // bags x kg/bag product that net weight is already derived from.
          const bagGross = Number(lot.bags ?? 0) * Number(lot.kg_per_bag ?? 0);
          const gross = lot.gross_wt == null ? bagGross : Number(lot.gross_wt);
          const invoiceNos = (lot.lot_invoices ?? []).map((row) => formatFourDigitNo(row.invoice_no)).filter(Boolean);
          return {
            id: lot.id,
            saleId: lot.sale_id,
            invoiceNo: invoiceNos.length > 0 ? invoiceNos.join(", ") : formatFourDigitNo(lot.invoice_no),
            lotNo: formatFourDigitNo(lot.lot_no) || null,
            grade: lot.grade,
            bags: lot.bags,
            kgPerBag: lot.kg_per_bag == null ? null : Number(lot.kg_per_bag),
            sampleKg: lot.sample_allowance == null ? null : Number(lot.sample_allowance),
            netWt: lot.net_wt == null ? null : Number(lot.net_wt),
            mfDate: lot.mf_date ?? null,
            bagType: lot.bag_type ?? null,
            chestType: lot.chest_type ?? null,
            chestNumbers: lot.chest_numbers ?? null,
            moistureLevel: lot.moisture_level == null ? null : Number(lot.moisture_level),
            state: lot.state,
            shutout: Boolean(lot.shutout),
            shutoutReason: lot.shutout_reason ?? null,
            unsold: isUnsoldLot(lot, soldGroups.has(groupOfLot(lot))),
            reprint: isReprintRow(lot),
            mark: markLabel(lot.marks),
            brokerInvoiceNo: formatFourDigitNo(invoice?.sale_no ?? null),
            saleNo: formatSaleNo(invoice?.target_sale_no ?? null) || null,
            allWeight: gross > 0 ? gross : null,
            nextSaleNo: nextSaleByParent.get(lot.id) ?? null,
            previousSaleNo: sourceLotId(lot)
              ? formatSaleNo(lotById.get(sourceLotId(lot)!)?.auction_sales?.target_sale_no ?? null) || null
              : null,
            broker: invoice?.brokers?.name ?? "—",
            sellingMark: markLabel(invoice?.marks ?? null) ?? "—",
            dispatchDate: invoice?.dispatch_date ?? null,
            saleDate: invoice?.sale_date ?? null,
            biStatus: invoice?.status ?? "",
            // This row is the invoice's current position; any other row for it
            // is an earlier sale kept as history.
            activeInvoice: saleRank(lot) === latestSaleByInvoice.get(formatFourDigitNo(lot.invoice_no)),
          };
        }),
      };
    },
  },
  "auction.marks": {
    moduleKey: "auction",
    sharedFlows: ["auction-registry", "auction-dispatch-detail"],
    parse: parseNoParams,
    search: { columns: {
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("marks").select("id, code, name, address"));
      const { data, error } = await applyListPage(query.order("code").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows, hasMore } = splitPage(data ?? [], search.page.limit);
      return { ok: true, rows, hasMore };
    },
  },
  "auction.broker-rates": {
    moduleKey: "auction",
    sharedFlows: ["auction-registry"],
    parse: parseNoParams,
    async load({ supabase }) {
      const { data, error } = await supabase
        .from("broker_rates")
        .select("id, broker_id, effective_from, brokerage_pct, insurance_per_kg, handling_per_kg, eplatform_per_kg, public_sale_ex_per_lot, documentation_per_lot, govt_relief_loan, charges_vat_pct, proceeds_vat_pct, brokers(name)")
        .order("effective_from", { ascending: false });
      if (error) return { ok: false, error: friendlyError(error) };
      return { ok: true, rows: rateListRows((data ?? []) as unknown as Record<string, unknown>[]) };
    },
  },
  "workforce.employment-types": workforceCatalogResource("employment-types", "workforce-employment-types"),
  "workforce.departments": workforceCatalogResource("departments", "workforce-departments"),
  "workforce.designations": workforceCatalogResource("designations", "workforce-designations"),
  "workforce.locations": workforceCatalogResource("locations", "workforce-locations"),
  "workforce.units": workforceCatalogResource("units", "workforce-units"),
  "workforce.templates": workforceCatalogResource("templates", "workforce-templates"),
  "workforce.fields": workforceCatalogResource("fields", "workforce-fields"),
  "workforce.template-fields": workforceCatalogResource("template-fields", "workforce-templates"),
  "workforce.activities": workforceCatalogResource("activities", "workforce-activities"),
  "workforce.type-activities": workforceCatalogResource("type-activities", "employee-type-rules"),
  "workforce.performance-templates": workforceCatalogResource("performance-templates", "workforce-performance-templates"),
  "workforce.indicators": workforceCatalogResource("indicators", "workforce-indicators"),
  "workforce.types": workforceResource("types", "employee-types"),
  "workforce.payTypes": workforceResource("payTypes", "pay-types"),
  "workforce.employees": workforceResource("employees", "employees"),
  "workforce.shifts": workforceResource("shifts", "work-reporting"),
  "workforce.rates": workforceResource("rates", "pay-rules"),
  "workforce.adjustments": workforceResource("adjustments", "payroll"),
  "stock.reports": {
    moduleKey: "stock-reports",
    parse: parseNoParams,
    search: { freeTextColumns: ["grade"], columns: {
      grade: { column: "grade", mode: "equals" },
      reportedDate: { column: "reported_date", mode: "equals" },
      quantityKg: { column: "quantity_kg", mode: "equals" },
      reporter: { column: "users.name", mode: "contains", embed: "users" },
    } },
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("tea_stock_reports")
        .select("id, grade, quantity_kg, reported_at, reported_date, users!inner(name)"));
      const { data, error } = await applyListPage(query.order("reported_at", { ascending: false }).order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows, hasMore } = splitPage(data ?? [], search.page.limit);
      return { ok: true, hasMore, rows: rows.map((row) => ({
        id: row.id, grade: row.grade, quantityKg: Number(row.quantity_kg),
        reportedAt: row.reported_at, reportedDate: row.reported_date,
        reporter: (row.users as unknown as { name: string }).name,
      })) };
    },
  },
  "auction.grades": {
    moduleKey: "auction",
    sharedFlows: ["auction-settings"],
    parse: parseNoParams,
    async load({ supabase }) {
      const [{ data: grades, error }, { data: aliases, error: aliasError }] = await Promise.all([
        supabase.from("auction_grades").select("id, code, name, active, sort_order, sample_weight, default_kg_per_bag").order("sort_order").order("code"),
        supabase.from("auction_grade_aliases").select("grade_id, alias").order("alias"),
      ]);
      if (error || aliasError) return { ok: false, error: friendlyError(error ?? aliasError) };
      const aliasesByGrade = new Map<string, string[]>();
      for (const alias of (aliases ?? []) as { grade_id: string; alias: string }[]) {
        aliasesByGrade.set(alias.grade_id, [...(aliasesByGrade.get(alias.grade_id) ?? []), alias.alias]);
      }
      return {
        ok: true,
        rows: ((grades ?? []) as { id: string; code: string; name: string; active: boolean; sort_order: number | null; sample_weight: string | number | null; default_kg_per_bag: string | number | null }[]).map((grade) => ({
          id: grade.id,
          code: grade.code,
          name: grade.name,
          active: grade.active,
          sortOrder: grade.sort_order ?? 0,
          sampleWeight: grade.sample_weight == null ? null : Number(grade.sample_weight),
          defaultKgPerBag: grade.default_kg_per_bag == null ? null : Number(grade.default_kg_per_bag),
          aliases: aliasesByGrade.get(grade.id) ?? [],
        })),
      };
    },
  },
  "auction.invoice-prefixes": {
    moduleKey: "auction",
    sharedFlows: ["auction-invoice-prefixes"],
    parse: parseNoParams,
    search: {
      columns: { createdAt: { column: "created_at", mode: "day" } },
      // `active` is a boolean column but the list shows (and filters on)
      // "Active"/"Inactive", so it can only be matched row-level.
      computed: ["active"],
    },
    async load({ supabase }, _params, search) {
      const { data, error } = await search.apply(supabase
        .from("invoice_number_prefixes")
        .select("id, category, prefix, active, created_at"))
        .order("category")
        .order("prefix");
      if (error) return { ok: false, error: friendlyError(error) };
      return {
        ok: true,
        rows: ((data ?? []) as { id: string; category: string; prefix: string; active: boolean; created_at: string | null }[]).map((row) => ({
          id: row.id,
          category: row.category,
          prefix: row.prefix,
          active: row.active,
          createdAt: row.created_at,
        })),
      };
    },
  },
  "auction.prefix-approvals": {
    moduleKey: "auction",
    sharedFlows: ["auction-prefix-approvals"],
    parse: parseNoParams,
    async load({ supabase }) {
      const [{ data, error }, { data: prefixRows, error: prefixError }] = await Promise.all([
        supabase
          .from("invoice_prefix_exceptions")
          .select("id, category, requested_prefix_id, context_id, payload, status, requested_by, requested_at, decided_by, decided_at, created_record_id, note")
          .order("requested_at", { ascending: false }),
        supabase.from("invoice_number_prefixes").select("id, prefix"),
      ]);
      if (error || prefixError) return { ok: false, error: friendlyError(error ?? prefixError) };
      const prefixById = new Map(((prefixRows ?? []) as { id: string; prefix: string }[]).map((p) => [p.id, p.prefix]));
      const userIds = [...new Set(
        (data ?? []).flatMap((row) => [row.requested_by as string | null, row.decided_by as string | null]).filter((id): id is string => Boolean(id)),
      )];
      const { data: userRows } = userIds.length
        ? await supabase.from("users").select("id, name").in("id", userIds)
        : { data: [] as { id: string; name: string }[] };
      const nameById = new Map(((userRows ?? []) as { id: string; name: string }[]).map((u) => [u.id, u.name]));
      return {
        ok: true,
        rows: ((data ?? []) as {
          id: string; category: string; requested_prefix_id: string; context_id: string | null;
          payload: Record<string, unknown>; status: string; requested_by: string | null; requested_at: string | null;
          decided_by: string | null; decided_at: string | null; created_record_id: string | null; note: string | null;
        }[]).map((row) => ({
          id: row.id,
          category: row.category,
          requestedPrefix: prefixById.get(row.requested_prefix_id) ?? "—",
          contextId: row.context_id,
          status: row.status,
          requestedByName: row.requested_by ? nameById.get(row.requested_by) ?? null : null,
          requestedAt: row.requested_at,
          decidedByName: row.decided_by ? nameById.get(row.decided_by) ?? null : null,
          decidedAt: row.decided_at,
          createdRecordId: row.created_record_id,
          note: row.note,
          payload: row.payload ?? {},
        })),
      };
    },
  },
  "auction.warehouses": {
    moduleKey: "auction",
    sharedFlows: ["auction-warehouses", "auction-bundled-dispatch-details"],
    parse: parseNoParams,
    search: {},
    async load({ supabase }, _params, search) {
      const query = search.apply(supabase.from("auction_warehouses").select("id, name, active"));
      const { data, error } = await applyListPage(query.order("name").order("id"), search.page);
      if (error) return { ok: false, error: friendlyError(error) };
      const { rows, hasMore } = splitPage(data ?? [], search.page.limit);
      return { ok: true, rows, hasMore };
    },
  },
  "auction.broker-grade-thresholds": {
    moduleKey: "auction",
    sharedFlows: ["auction-settings"],
    parse: parseNoParams,
    async load({ supabase }) {
      const [{ data: brokers, error: brokerError }, { data: grades, error: gradeError }, { data: thresholds, error: thresholdError }] = await Promise.all([
        supabase.from("brokers").select("id, name").order("name"),
        supabase.from("auction_grades").select("id, code").eq("active", true).order("sort_order").order("code"),
        supabase.from("broker_grade_thresholds").select("broker_id, grade_id, min_net_kg, applies"),
      ]);
      const error = brokerError ?? gradeError ?? thresholdError;
      if (error) return { ok: false, error: friendlyError(error) };
      const byPair = new Map(((thresholds ?? []) as { broker_id: string; grade_id: string; min_net_kg: string | number; applies: boolean }[]).map((row) => [`${row.broker_id}:${row.grade_id}`, row]));
      const rows = ((brokers ?? []) as { id: string; name: string }[]).flatMap((broker) =>
        ((grades ?? []) as { id: string; code: string }[]).map((grade) => {
          const threshold = byPair.get(`${broker.id}:${grade.id}`);
          return {
            key: `${broker.id}:${grade.id}`,
            brokerId: broker.id,
            brokerName: broker.name,
            gradeId: grade.id,
            gradeCode: grade.code,
            minNetKg: threshold ? Number(threshold.min_net_kg) : 0,
            applies: threshold?.applies ?? false,
          };
        }),
      );
      return { ok: true, rows };
    },
  },
  "auction.sale-lines": {
    moduleKey: "auction",
    sharedFlows: ["auction-sale-detail"],
    parse: parseSaleParams,
    async load({ supabase, profile }, params) {
      const saleId = params.saleId as string;

      const { data: currentDispatch, error: currentDispatchError } = await supabase
        .from("auction_sales")
        .select("sale_no, target_sale_no")
        .eq("factory_id", profile.factory_id)
        .eq("id", saleId)
        .maybeSingle();
      if (currentDispatchError) return { ok: false, error: friendlyError(currentDispatchError) };
      if (!currentDispatch) return { ok: false, error: "Sale not found." };
      const saleNo = (currentDispatch.target_sale_no as string | null) || (currentDispatch.sale_no as string | null) || saleId;

      const [{ data: allDispatches, error: dispatchError }, { data: allLots, error: lotError }] = await Promise.all([
        supabase
          .from("auction_sales")
          .select("id, sale_no, target_sale_no, broker_id, brokers(name)")
          .eq("factory_id", profile.factory_id)
          .eq("sale_kind", "dispatch"),
        supabase
          .from("auction_lots")
          .select(`id, sale_id, invoice_no, provisional_sale_no, final_sale_no, previous_sale_no, lot_no, grade, bags, kg_per_bag, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, state, ${LOT_FLAG_SELECT}, reprint_source_lot_id, skipped_source_lot_id, lot_invoices(invoice_no), marks(code, name)`)
          .eq("factory_id", profile.factory_id)
          .order("invoice_no"),
      ]);
      if (dispatchError || lotError) return { ok: false, error: friendlyError(dispatchError ?? lotError) };

      const allLotRows = (allLots ?? []) as unknown as RefreshLotRow[];
      const assignedDispatchIds = new Set(
        allLotRows
          .filter((lot) => saleNoMatches(lot.final_sale_no || lot.provisional_sale_no, saleNo))
          .map((lot) => lot.sale_id),
      );
      const dispatches = (allDispatches ?? []).filter((dispatch) =>
        assignedDispatchIds.has(dispatch.id as string)
        || saleNoMatches(dispatch.target_sale_no as string | null, saleNo)
        // Own-number fallback only without a target, or dispatch 0020 joins sale 20.
        || (!dispatch.target_sale_no && saleNoMatches(dispatch.sale_no as string | null, saleNo)),
      );
      const dispatchIds = new Set(dispatches.map((dispatch) => dispatch.id as string));
      const dispatchSaleNoById = new Map(
        (allDispatches ?? []).map((dispatch) => [
          dispatch.id as string,
          ((dispatch.target_sale_no as string | null) || (dispatch.sale_no as string | null)) ?? null,
        ]),
      );
      const lotRows = allLotRows.filter((lot) =>
        saleNoMatches(lot.final_sale_no || lot.provisional_sale_no || dispatchSaleNoById.get(lot.sale_id) || null, saleNo));
      const lotIds = lotRows.map((lot) => lot.id);
      const [{ data: lines, error: lineError }, { data: reprintTouchedLots, error: reprintError }] = lotIds.length > 0
        ? await Promise.all([
            supabase
              .from("sale_lines")
              .select("lot_id, net_wt, price_per_kg, proceeds, vat_amount, on_guarantee, buyers(name, vat_no)")
              .eq("factory_id", profile.factory_id)
              .in("lot_id", lotIds),
            // Factory-wide, not scoped to this sale's lots: a re-print's chain
            // can span multiple sales (a failed lot re-catalogues into a new
            // dispatch invoice/sale), so the id and state of every node need to
            // be known to compute a chain-wide count for any lot in it.
            supabase
              .from("auction_lots")
              .select("id, reprint_source_lot_id, unsold, reprint")
              .eq("factory_id", profile.factory_id)
              .or("unsold.is.true,reprint.is.true,reprint_source_lot_id.not.is.null"),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];
      if (lineError || reprintError) return { ok: false, error: friendlyError(lineError ?? reprintError) };

      const dispatchById = new Map((dispatches ?? []).map((dispatch) => [
        dispatch.id as string,
        {
          saleNo: dispatch.sale_no as string | null,
          broker: (dispatch as unknown as { brokers: { name: string } | null }).brokers?.name ?? null,
        },
      ]));
      const lineByLotId = new Map(
        ((lines ?? []) as unknown as RefreshSaleLineRow[])
          .filter((line) => line.lot_id)
          .map((line) => [line.lot_id as string, line]),
      );
      const reprintCountByLotId = reprintCountsByLotId(
        (reprintTouchedLots ?? []) as { id: string; reprint_source_lot_id: string | null; unsold: boolean | null; reprint: boolean | null }[],
      );
      // A carried-forward lot's parent can be in ANY earlier sale, not just
      // one of this sale's own dispatches, so both maps below are built from
      // the factory-wide fetches, not the ones scoped to this sale.
      const lotById = new Map(allLotRows.map((lot) => [lot.id, lot]));
      // Only target_sale_no. sale_no is the broker's own invoice reference
      // ("26B01-0069") and is never an auction sale number, so it must not be
      // used as a fallback here — a missing target means "unknown", not that.
      const targetSaleNoByDispatchId = new Map((allDispatches ?? []).map((dispatch) => [
        dispatch.id as string,
        dispatch.target_sale_no as string | null,
      ]));
      // Which BROKER sold something in which sale. Built factory-wide, because
      // a lot's dispatch invoice can be a sibling dispatch outside this group.
      const brokerBySaleId = new Map((allDispatches ?? []).map((d) => [d.id as string, d.broker_id as string | null]));
      const saleNoOfLot = (lot: RefreshLotRow) =>
        lot.final_sale_no || lot.provisional_sale_no || targetSaleNoByDispatchId.get(lot.sale_id) || null;
      const groupOf = (lot: RefreshLotRow) =>
        brokerSaleKey(brokerBySaleId.get(lot.sale_id), saleNoOfLot(lot));
      const soldGroups = soldBrokerSaleKeys(allLotRows.map((lot) => ({
        state: lot.state,
        brokerId: brokerBySaleId.get(lot.sale_id) ?? null,
        saleNo: saleNoOfLot(lot),
      })));

      return {
        ok: true,
        rows: lotRows.map((lot) => {
          const line = lineByLotId.get(lot.id);
          const dispatch = dispatchById.get(lot.sale_id);
          const parentId = sourceLotId(lot);
          const parentLot = parentId ? lotById.get(parentId) : undefined;
          // The sale that last catalogued the parent lot. The lot's own
          // final/provisional number is the authority — the same pair the sale
          // filter above uses — with the parent dispatch's target as backstop.
          const previousSaleNo = formatSaleNo(lot.previous_sale_no ?? null) || (parentLot
            ? formatSaleNo(
                parentLot.final_sale_no
                  || parentLot.provisional_sale_no
                  || targetSaleNoByDispatchId.get(parentLot.sale_id)
                  || null,
              ) || null
            : null);
          const invoices = (lot.lot_invoices ?? []).map((invoice) => formatFourDigitNo(invoice.invoice_no)).filter(Boolean);
          const state = stateBucket(lot.state);
          return {
            id: lot.id,
            saleId: lot.sale_id,
            dispatchId: dispatchById.has(lot.sale_id) ? lot.sale_id : null,
            dispatchSaleNo: dispatch?.saleNo ? formatFourDigitNo(dispatch.saleNo) : null,
            broker: dispatch?.broker ?? null,
            mark: lot.marks ? `${lot.marks.code}${lot.marks.name ? ` — ${lot.marks.name}` : ""}` : null,
            lotNo: formatFourDigitNo(lot.lot_no),
            invoiceNo: invoices.length > 0 ? invoices.join(", ") : formatFourDigitNo(lot.invoice_no),
            grade: lot.grade ?? null,
            state: lot.state ?? null,
            stateLabel: state.label,
            stateStyle: state.style,
            shutout: Boolean(lot.shutout),
            shutoutReason: lot.shutout_reason ?? null,
            unsold: isUnsoldLot(lot, soldGroups.has(groupOf(lot))),
            buyerName: line?.buyers?.name ?? null,
            buyerVatNo: line?.buyers?.vat_no ?? null,
            bags: lot.bags ?? null,
            kgPerBag: lot.kg_per_bag != null ? Number(lot.kg_per_bag) : null,
            sampleKg: lot.sample_allowance != null ? Number(lot.sample_allowance) : null,
            netWt: Number(line?.net_wt ?? lot.net_wt ?? 0),
            mfDate: lot.mf_date ?? null,
            bagType: lot.bag_type ?? null,
            chestType: lot.chest_type ?? null,
            chestNumbers: lot.chest_numbers ?? null,
            moistureLevel: lot.moisture_level == null ? null : Number(lot.moisture_level),
            pricePerKg: line?.price_per_kg != null ? Number(line.price_per_kg) : null,
            proceeds: line?.proceeds != null ? Number(line.proceeds) : null,
            vatAmount: line?.vat_amount != null ? Number(line.vat_amount) : null,
            onGuarantee: line?.on_guarantee == null ? null : Boolean(line.on_guarantee),
            reprint: isReprintRow(lot),
            reprintRegistered: Boolean(lot.reprint_registered),
            skippedSale: Boolean(lot.skipped_sale),
            // Only the origin row carries it; the destination row IS that sale.
            skippedSaleNo: formatSaleNo(lot.skipped_sale_no ?? null) || null,
            // The pair above, as the one question the sale totals ask: has this
            // lot left for a later sale? Kept as a column so the same answer
            // drives the header figures and the "Hide skipped sales" filter.
            skippedAway: Boolean(lot.skipped_sale) && Boolean(lot.skipped_sale_no),
            previousSaleNo,
            // Tri-state, so it still carries a label: the server row filter
            // compares row PROPERTIES, and "true" does not contain "guarantee".
            // Plain booleans need no such field — the framework matches Yes/No
            // against the boolean itself.
            guaranteeLabel: line?.on_guarantee == null ? "Not sold" : line.on_guarantee ? "Guarantee" : "Cash",
            reprintCount: reprintCountByLotId.get(lot.id) ?? 0,
          };
        }),
      };
    },
  },
};

/**
 * Resolves one allowlisted read model with fresh auth and tenant scope.
 * Unknown keys and unexpected parameters are rejected before any query runs.
 *
 * Every resource — opted into `search` or not — gets the same
 * generic search-state resolution: the caller's own saved criteria (restored
 * when no explicit search is in flight), merged with any role lock (which
 * always wins), enforced server-side via a row-level filter on the loader's
 * output even when the loader itself can't push filtering into SQL.
 */
export async function loadListResource<Key extends ListResourceKey>(
  request: ListResourceRequest<Key>,
  search?: ListResourceSearch,
): Promise<ListRefreshResult<ListResourceRow<Key>>> {
  const candidate = request as { key?: string; params?: unknown };
  if (!candidate || !isListResourceKey(candidate.key) || !Object.hasOwn(resources, candidate.key)) {
    return { ok: false, error: "Unknown list resource." };
  }
  const definition = resources[candidate.key as ListResourceKey];
  const parsed = definition.parse(candidate.params);
  if (!parsed.ok) return { ok: false, error: parsed.error };

  if (!definition.moduleKey && candidate.key !== "framework.search-state") return { ok: false, error: "Missing module registration." };
  const context = definition.moduleKey
    ? await requireModuleAccess(definition.moduleKey, typeof definition.sharedFlows === "function" ? definition.sharedFlows(parsed.value) : definition.sharedFlows)
    : await requireProfile(ALL_WEB_ROLES);

  // The synthetic search-state resource doesn't itself need restore/merge —
  // it IS the thing that supplies restore/merge to every other resource.
  if (candidate.key === "framework.search-state") {
    return definition.load(context, parsed.value, {
      criteria: {},
      advancedQuery: null,
      page: { offset: 0, limit: DEFAULT_LIST_PAGE_SIZE },
      columns: {},
      apply: (query) => query,
    }) as Promise<ListRefreshResult<ListResourceRow<Key>>>;
  }

  const listScope = candidate.key;
  const state = await resolveListSearchState(context.supabase, context.profile, listScope);
  const criteria = mergeListCriteria({ saved: state.saved, locked: state.locked, requested: search?.criteria });
  const requestedAdvancedQuery = search?.advancedQuery ?? state.savedAdvancedQuery ?? null;
  // The locked prefix is always ANDed in, never optional — a client that
  // omits it (or a locked role trying to bypass it) still gets it enforced,
  // both here (pushed into SQL where the resource supports it) and again in
  // the row-level fallback filter below.
  const advancedQuery = mergeAdvancedQuery({ lockedAdvancedQuery: state.lockedAdvancedQuery, requested: requestedAdvancedQuery });
  const limit = search?.limit ?? DEFAULT_LIST_PAGE_SIZE;
  const columns = definition.search ?? {};

  const result = await definition.load(context, parsed.value, {
    criteria,
    advancedQuery,
    page: { offset: search?.offset ?? 0, limit },
    columns,
    apply: (query) => applyAdvancedQuery(applyListFilters(query, criteria, columns), advancedQuery, columns),
  });
  if (!result.ok) return result as ListRefreshResult<ListResourceRow<Key>>;

  const rows = filterRowsByAdvancedQuery(filterRowsByCriteria(result.rows, criteria), advancedQuery);
  return {
    ok: true,
    rows: rows as ListResourceRow<Key>[],
    hasMore: definition.search ? Boolean((result as { hasMore?: boolean }).hasMore) : false,
    savedCriteria: state.saved ?? undefined,
    savedAdvancedQuery: state.savedAdvancedQuery,
    locked: state.locked,
    lockedAdvancedQuery: state.lockedAdvancedQuery,
    canManageLocks: state.canManageLocks,
  };
}
