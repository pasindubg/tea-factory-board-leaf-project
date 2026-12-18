"use server";

import { revalidatePath } from "next/cache";
import { requireModuleAccess } from "@/lib/profile";
import { deleteTenantRow } from "@/lib/tenant-data";
import { friendlyError } from "@/lib/errors";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import { invoiceMatchKey, type AckLot } from "@tea/api";
import { AUC, canonicalGrade, conflictingSaleDateError, str, num, toISODate, writeAudit, gradeAliasMap, gradeRulesByCode, isRecordId, nextDispatchNo, notAnExisting, saleGroupIds, unsoldBlockedReason, type Supa } from "./_shared";
import { syncDispatchForBrokerInvoice } from "./bundled-dispatches";
import { formatFourDigitNo, formatSaleNo, saleNoKey, saleNoMatches } from "@/lib/modules/auction/sale-number";
import { isLotState } from "@/lib/modules/auction/lot-states";
import { isPlaceholderBrokerName } from "@/lib/modules/auction/placeholder-broker";
import type { LotRow } from "@/lib/modules/auction/[saleId]/lot-row";
import { buildCompositeInvoiceNo, invoiceSeqOf, parseCompositeInvoiceNo, resolveInvoicePrefix } from "@/lib/modules/auction/invoice-number";
import { lotRangeError } from "@/lib/modules/auction/lot-fields";
import { resolveBrokerInvoiceForLot } from "./sales";

async function dispatchEditError(
  supabase: Supa,
  saleId: string,
  factoryId: string,
  role: string,
) {
  if (role === "owner") return null;
  const { data: sale, error } = await supabase
    .from("auction_sales")
    .select("status")
    .eq("id", saleId)
    .eq("factory_id", factoryId)
    .maybeSingle();
  if (error) return friendlyError(error);
  const status = sale?.status as string | null | undefined;
  if (status !== "draft" && status !== "dispatched") {
    return "Only the owner can edit this dispatch invoice after it is confirmed.";
  }
  return null;
}

function invoiceNumbers(formData: FormData) {
  return [...new Set(
    formData
      .getAll("invoice_no")
      .map((value) => formatFourDigitNo(str(value)))
      .filter(Boolean),
  )];
}

function sampleAllowance(formData: FormData) {
  return Math.max(0, num(formData.get("sample_allowance")) || 0);
}

const ESTATE_INVOICE_SELECT = "mf_date, bag_type, chest_type, chest_numbers, moisture_level";

/**
 * The columns the printed TEA ESTATE INVOICE carries and nothing else derives.
 * All optional, and all written the same way on create and on edit, so the two
 * paths cannot drift into accepting different fields.
 */
function estateInvoiceFields(formData: FormData) {
  const moisture = str(formData.get("moisture_level"));
  return {
    mf_date: str(formData.get("mf_date")) || null,
    bag_type: str(formData.get("bag_type")) || null,
    chest_type: str(formData.get("chest_type")) || null,
    chest_numbers: str(formData.get("chest_numbers")) || null,
    moisture_level: moisture ? num(formData.get("moisture_level")) : null,
  };
}

/**
 * The same columns carried onto a row backfilled for an earlier sale. It is the
 * same physical tea in a sale the system never saw, so it was manufactured and
 * packed the same way — leaving the fields blank would make the earlier sheet
 * disagree with the later one about a fact that cannot have changed.
 */
function copiedEstateInvoiceFields(lot: Partial<Record<string, unknown>> | undefined) {
  return {
    mf_date: (lot?.mf_date as string | null) ?? null,
    bag_type: (lot?.bag_type as string | null) ?? null,
    chest_type: (lot?.chest_type as string | null) ?? null,
    chest_numbers: (lot?.chest_numbers as string | null) ?? null,
    moisture_level: (lot?.moisture_level as string | number | null) ?? null,
  };
}

function netWeight(bags: number, kgPerBag: number, sampleKg = 0) {
  return Number(Math.max(0, bags * kgPerBag - sampleKg).toFixed(2));
}

/** Blank moisture is "not measured", not zero — a range check must skip it. */
function moistureOf(formData: FormData): number | null {
  const raw = str(formData.get("moisture_level"));
  return raw ? num(formData.get("moisture_level")) : null;
}

async function syncDispatchStatusFromLots(supabase: Supa, saleId: string, factoryId: string): Promise<ListMutationResult> {
  const [{ data: sale, error: saleError }, { data: lots, error: lotsError }] = await Promise.all([
    supabase.from("auction_sales").select("status").eq("id", saleId).eq("factory_id", factoryId).maybeSingle(),
    supabase.from("auction_lots").select("state").eq("sale_id", saleId).eq("factory_id", factoryId),
  ]);
  if (saleError || lotsError) return { ok: false, error: friendlyError(saleError ?? lotsError) };
  const current = sale?.status as string | null | undefined;
  if (!current) return { ok: false, error: "Dispatch Invoice not found while updating its status." };
  if (["catalogued", "settled", "broker_statement"].includes(current)) return { ok: true };

  const states = (lots ?? []).map((lot) => lot.state as string | null);
  const cataloguedLots = states.filter((state) =>
    ["acknowledged", "valued", "sold"].includes(state ?? ""),
  ).length;

  let nextStatus: string | null = null;
  if (cataloguedLots > 0 && ["draft", "dispatched", "invoiced", "grn"].includes(current)) {
    nextStatus = "catalogued";
  }

  if (nextStatus && nextStatus !== current) {
    const { data: updated, error: updateError } = await supabase
      .from("auction_sales")
      .update({ status: nextStatus })
      .eq("id", saleId)
      .eq("factory_id", factoryId)
      .select("id")
      .maybeSingle();
    if (updateError) return { ok: false, error: friendlyError(updateError) };
    if (!updated) return { ok: false, error: "Dispatch Invoice changed before its status could be updated." };
  }
  return { ok: true };
}

/**
 * Where a clashing invoice number already sits, said plainly.
 *
 * "Already attached to another dispatch invoice" was asserted without ever
 * checking: re-using a number inside the SAME invoice reported it as being on
 * a different one, and sent the operator hunting for an invoice that did not
 * exist. Naming the actual invoice — or saying "this one" — is the difference
 * between a fixable message and a wild goose chase.
 */
async function invoiceConflictMessage(
  supabase: Supa,
  factoryId: string,
  invoiceNo: string,
  conflictLotId: string | null,
  currentSaleId?: string,
): Promise<string> {
  const { data: lot } = conflictLotId
    ? await supabase.from("auction_lots").select("sale_id").eq("id", conflictLotId).eq("factory_id", factoryId).maybeSingle()
    : { data: null };
  const conflictSaleId = (lot?.sale_id as string | undefined) ?? null;
  if (conflictSaleId && currentSaleId && conflictSaleId === currentSaleId) {
    return `Invoice ${invoiceNo} is already on THIS dispatch invoice. Use a different invoice number for this lot.`;
  }
  const { data: sale } = conflictSaleId
    ? await supabase.from("auction_sales").select("sale_no").eq("id", conflictSaleId).eq("factory_id", factoryId).maybeSingle()
    : { data: null };
  const where = sale?.sale_no ? `dispatch invoice ${sale.sale_no as string}` : "another dispatch invoice";
  return `Invoice ${invoiceNo} is already attached to ${where}.`;
}

async function ensureInvoiceNumbersUnused(
  supabase: Supa,
  factoryId: string,
  invoices: string[],
  excludeLotId?: string,
  currentSaleId?: string,
) {
  if (invoices.length === 0) return null;
  const wanted = new Set(invoices.map(formatFourDigitNo));
  const { data, error } = await supabase
    .from("lot_invoices")
    .select("invoice_no, lot_id")
    .eq("factory_id", factoryId)
    // Filtered in the database, not after downloading it. This used to pull
    // EVERY lot invoice the factory has ever issued to check one number, so
    // each saved lot got slower as the season went on. Both spellings are
    // asked for because a legacy row may not be zero-padded, and the
    // comparison below still normalises whatever comes back.
    .in("invoice_no", [...new Set([...invoices, ...wanted])]);
  if (error) return friendlyError(error);
  const conflict = (data ?? []).find(
    (row) => wanted.has(formatFourDigitNo(row.invoice_no as string)) && (!excludeLotId || row.lot_id !== excludeLotId),
  );
  if (conflict) {
    return invoiceConflictMessage(supabase, factoryId, conflict.invoice_no as string, (conflict.lot_id as string) ?? null, currentSaleId);
  }
  return null;
}

async function reusableReprintSourceForInvoices(
  supabase: Supa,
  factoryId: string,
  invoices: string[],
  currentSaleId?: string,
): Promise<{ ok: true; sourceLotId: string | null } | { ok: false; error: string }> {
  if (invoices.length === 0) return { ok: true, sourceLotId: null };
  const wanted = new Set(invoices.map(formatFourDigitNo));
  const { data: invoiceRows, error: invoiceError } = await supabase
    .from("lot_invoices")
    .select("invoice_no, lot_id")
    .eq("factory_id", factoryId)
    // Same reason as ensureInvoiceNumbersUnused: ask for the handful of
    // numbers in hand rather than the factory's whole invoice history.
    .in("invoice_no", [...new Set([...invoices, ...wanted])]);
  if (invoiceError) return { ok: false, error: friendlyError(invoiceError) };
  const conflicts = (invoiceRows ?? []).filter((row) => wanted.has(formatFourDigitNo(row.invoice_no as string)));
  if (conflicts.length === 0) return { ok: true, sourceLotId: null };

  const lotIds = [...new Set(conflicts.map((row) => row.lot_id as string).filter(Boolean))];
  const { data: lots, error: lotsError } = await supabase
    .from("auction_lots")
    .select("id, state, unsold, reprint, created_at")
    .eq("factory_id", factoryId)
    .in("id", lotIds);
  if (lotsError) return { ok: false, error: friendlyError(lotsError) };
  const rows = (lots ?? []) as { id: string; state: string | null; unsold: boolean | null; reprint: boolean | null; created_at: string | null }[];
  const blocking = rows.find((lot) => !lot.unsold && !lot.reprint);
  if (blocking) {
    const conflict = conflicts.find((row) => row.lot_id === blocking.id);
    return { ok: false, error: await invoiceConflictMessage(supabase, factoryId, conflict?.invoice_no as string, blocking.id, currentSaleId) };
  }

  return {
    ok: true,
    sourceLotId: rows
      .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")))[0]?.id ?? null,
  };
}

async function appliedThresholdForLot(
  supabase: Supa,
  factoryId: string,
  saleId: string,
  grade: string,
) : Promise<{ ok: true; threshold: number | null } | { ok: false; error: string }> {
  const { data: sale, error: saleError } = await supabase
    .from("auction_sales")
    .select("broker_id")
    .eq("id", saleId)
    .eq("factory_id", factoryId)
    .single();
  if (saleError) return { ok: false, error: friendlyError(saleError) };
  const brokerId = sale?.broker_id as string | null | undefined;
  if (!brokerId) return { ok: false, error: "Dispatch Invoice has no broker for threshold validation." };
  const { data: gradeRow, error: gradeError } = await supabase
    .from("auction_grades")
    .select("id")
    .eq("factory_id", factoryId)
    .eq("code", grade)
    .eq("active", true)
    .maybeSingle();
  if (gradeError) return { ok: false, error: friendlyError(gradeError) };
  if (!gradeRow?.id) return { ok: true, threshold: null };
  const { data: threshold, error: thresholdError } = await supabase
    .from("broker_grade_thresholds")
    .select("min_net_kg, applies")
    .eq("factory_id", factoryId)
    .eq("broker_id", brokerId)
    .eq("grade_id", gradeRow.id)
    .maybeSingle();
  if (thresholdError) return { ok: false, error: friendlyError(thresholdError) };
  if (!threshold?.applies) return { ok: true, threshold: null };
  return { ok: true, threshold: Number(threshold.min_net_kg ?? 0) };
}

type SavedLotPatch = Pick<
  LotRow,
  "invoice_no" | "lot_no" | "grade" | "bags" | "kg_per_bag" | "sample_allowance" | "net_wt" |
  "mf_date" | "bag_type" | "chest_type" | "chest_numbers" | "moisture_level" | "state"
>;

export type UpdateLotResult =
  | { ok: true; row: SavedLotPatch; notice: string; invalidate?: Extract<ListMutationResult, { ok: true }>["invalidate"] }
  | { ok: false; error: string };

export async function updateLot(id: string, saleId: string, formData: FormData): Promise<UpdateLotResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-dispatch-detail", "auction-invoice-overview", "auction-bundled-dispatch-details"]);
  const editError = await dispatchEditError(supabase, saleId, profile.factory_id, profile.role);
  if (editError) return { ok: false, error: editError };
  const updates: Record<string, string | number | boolean | null> = {};
  const rawInvoiceList = invoiceNumbers(formData);
  const rawInvoiceNo = rawInvoiceList[0] ?? "";
  let invoiceNo = "";
  if (rawInvoiceNo) {
    const requestedPrefixId = str(formData.get("prefix_id")) || undefined;
    // Honour the prefix the user typed into the number itself — this screen
    // has no prefix picker, so it is the only way they can express one.
    const requestedPrefix = parseCompositeInvoiceNo(rawInvoiceNo)?.prefix;
    const prefixResult = await resolveInvoicePrefix({
      supabase, factoryId: profile.factory_id, category: "regular_invoice", role: profile.role, requestedPrefixId, requestedPrefix,
    });
    if (!prefixResult.ok) return { ok: false, error: prefixResult.error };
    if (prefixResult.needsApproval) {
      return {
        ok: false,
        error: "That prefix isn't the active one for regular invoices. Only owner, manager, or supervisor can assign an abnormal prefix directly — use the New lot flow for a supervisor-approved entry instead.",
      };
    }
    // invoiceSeqOf strips any prefix the edit form pre-filled, so re-saving a
    // lot cannot compose "26I01-26I01-0003".
    invoiceNo = buildCompositeInvoiceNo(prefixResult.prefix.prefix, invoiceSeqOf(rawInvoiceNo));
  }
  const grade = str(formData.get("grade"));
  const bags = num(formData.get("bags"));
  const kgPerBag = num(formData.get("kg_per_bag"));
  const sampleKg = sampleAllowance(formData);
  const lotNo = formatFourDigitNo(str(formData.get("lot_no")));
  const newState = str(formData.get("state"));
  // The Invoice Overview "Sale No." column shows the parent dispatch invoice's
  // own target_sale_no (every lot under it shares the one value — see
  // auction.invoice-overview in list-resource-registry.ts), so editing it here
  // writes through to auction_sales rather than this lot row.
  const targetSaleNoRaw = formData.has("target_sale_no") ? formatSaleNo(str(formData.get("target_sale_no"))) : null;
  if (formData.has("target_sale_no") && !targetSaleNoRaw) return { ok: false, error: "Sale number is required." };
  if (invoiceNo) updates.invoice_no = invoiceNo;
  if (grade) updates.grade = grade;
  // Always update lot_no if present in the form (even if clearing it)
  if (formData.has("lot_no")) updates.lot_no = lotNo || null;
  const rangeError = lotRangeError({
    bags: bags > 0 ? bags : null,
    kgPerBag: kgPerBag > 0 ? kgPerBag : null,
    sampleKg: formData.has("sample_allowance") ? sampleKg : null,
    moisture: moistureOf(formData),
  });
  if (rangeError) return { ok: false, error: rangeError };
  if (bags > 0 && kgPerBag > 0 && sampleKg >= bags * kgPerBag) {
    return { ok: false, error: "Sample weight must be less than the gross lot weight." };
  }
  if (grade) {
    const rule = (await gradeRulesByCode(supabase, profile.factory_id, [grade])).get(grade);
    // The foreign key would reject this too, but only the caller knows which
    // value was typed — see gradeRulesByCode.
    if (!rule) return { ok: false, error: notAnExisting(grade, "tea grade") };
    const minKgPerBag = rule.minKgPerBag;
    if (kgPerBag > 0 && minKgPerBag != null && minKgPerBag > 0 && kgPerBag < minKgPerBag) {
      return { ok: false, error: `kg/bag for grade ${grade} must be at least ${minKgPerBag.toFixed(2)} kg (factory minimum).` };
    }
  }
  if (bags > 0) updates.bags = bags;
  if (kgPerBag > 0) updates.kg_per_bag = kgPerBag;
  if (formData.has("sample_allowance")) updates.sample_allowance = sampleKg;
  if (bags > 0 && kgPerBag > 0) updates.net_wt = netWeight(bags, kgPerBag, sampleKg);
  // Estate-invoice columns are free text the operator owns, so an empty field
  // means "clear it" — only a field the form actually submitted is touched.
  for (const [field, value] of Object.entries(estateInvoiceFields(formData))) {
    if (formData.has(field)) updates[field] = value;
  }

  // State override — owners only, for when the PDF parser missed something.
  const isOwner = profile.role === "owner";
  if (newState && isOwner && !isLotState(newState)) {
    return { ok: false, error: `Invalid lot state: ${newState}.` };
  }
  if (newState && isOwner && isLotState(newState)) {
    updates.state = newState;
  }
  if (isOwner && formData.has("shutout")) {
    const shutout = str(formData.get("shutout")) === "true";
    updates.shutout = shutout;
    updates.shutout_reason = shutout ? str(formData.get("shutout_reason")) || "Manual override" : null;
  }
  for (const flag of ["unsold", "reprint", "withdrawn", "not_valued", "missing", "settled"] as const) {
    if (isOwner && formData.has(flag)) updates[flag] = str(formData.get(flag)) === "true";
  }
  if (!(newState && isOwner) && grade && bags > 0 && kgPerBag > 0) {
    const thresholdResult = await appliedThresholdForLot(supabase, profile.factory_id, saleId, grade);
    if (!thresholdResult.ok) return thresholdResult;
    const threshold = thresholdResult.threshold;
    const netWt = netWeight(bags, kgPerBag, sampleKg);
    if (threshold != null && threshold > 0 && netWt < threshold) {
      updates.shutout = true;
      updates.shutout_reason = `Below broker minimum ${threshold.toFixed(2)} kg for ${grade}`;
    }
  }

  if (Object.keys(updates).length === 0 && targetSaleNoRaw == null) {
    return { ok: false, error: "No lot changes were supplied." };
  }
  if (invoiceNo) {
    const invoiceConflict = await ensureInvoiceNumbersUnused(supabase, profile.factory_id, [invoiceNo], id, saleId);
    if (invoiceConflict) return { ok: false, error: invoiceConflict };
  }
  const lotSelect = `invoice_no, lot_no, grade, bags, kg_per_bag, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, state`;
  const { data: updatedLot, error: updateError } = Object.keys(updates).length > 0
    ? await supabase
      .from("auction_lots")
      .update(updates)
      .eq("id", id)
      .eq("sale_id", saleId)
      .eq("factory_id", profile.factory_id)
      .select(lotSelect)
      .single()
    : await supabase
      .from("auction_lots")
      .select(lotSelect)
      .eq("id", id)
      .eq("sale_id", saleId)
      .eq("factory_id", profile.factory_id)
      .single();
  if (updateError || !updatedLot) {
    return { ok: false, error: `Could not update lot: ${updateError ? friendlyError(updateError) : "lot not found"}.` };
  }
  if (targetSaleNoRaw) {
    // This moves the whole dispatch invoice to that sale, carrying its own sale
    // date with it — so the same one-date-per-sale rule applies here.
    const { data: invoiceDate } = await supabase
      .from("auction_sales").select("sale_date").eq("id", saleId).eq("factory_id", profile.factory_id).maybeSingle();
    const conflict = await conflictingSaleDateError(
      supabase, profile.factory_id, targetSaleNoRaw, (invoiceDate?.sale_date as string | null) ?? "", saleId,
    );
    if (conflict) return { ok: false, error: conflict };
    const { data: updatedSale, error: saleUpdateError } = await supabase
      .from("auction_sales")
      .update({ target_sale_no: targetSaleNoRaw })
      .eq("id", saleId)
      .eq("factory_id", profile.factory_id)
      .select("id")
      .maybeSingle();
    if (saleUpdateError) return { ok: false, error: friendlyError(saleUpdateError) };
    if (!updatedSale) return { ok: false, error: "Dispatch invoice not found." };
    // Lots that already have a final_sale_no carry an authoritative reconciled
    // assignment — this edit must not silently overwrite it, matching
    // updateSale's identical rule in _actions/sales.ts.
    const { error: lotCascadeError } = await supabase
      .from("auction_lots")
      .update({ provisional_sale_no: targetSaleNoRaw })
      .eq("sale_id", saleId)
      .eq("factory_id", profile.factory_id)
      .is("final_sale_no", null);
    if (lotCascadeError) return { ok: false, error: friendlyError(lotCascadeError) };
    revalidatePath(`${AUC}/${saleId}`);
  }
  if (invoiceNo) {
    const { data: existingInvoice, error: invoiceReadError } = await supabase
      .from("lot_invoices")
      .select("id")
      .eq("lot_id", id)
      .eq("factory_id", profile.factory_id)
      .maybeSingle();
    if (invoiceReadError) return { ok: false, error: friendlyError(invoiceReadError) };
    if (existingInvoice?.id) {
      const { error: invoiceUpdateError } = await supabase.from("lot_invoices").update({ invoice_no: invoiceNo }).eq("id", existingInvoice.id).eq("factory_id", profile.factory_id);
      if (invoiceUpdateError) return { ok: false, error: friendlyError(invoiceUpdateError) };
    } else {
      const { error: invoiceInsertError } = await supabase.from("lot_invoices").insert({
        factory_id: profile.factory_id,
        lot_id: id,
        invoice_no: invoiceNo,
      });
      if (invoiceInsertError) return { ok: false, error: friendlyError(invoiceInsertError) };
    }
  }
  const synced = await syncDispatchStatusFromLots(supabase, saleId, profile.factory_id);
  if (!synced.ok) return synced;
  return {
    ok: true,
    notice: "Lot updated.",
    invalidate: OVERVIEW_INVALIDATION(saleId),
    row: {
      invoice_no: updatedLot.invoice_no as string | null,
      lot_no: updatedLot.lot_no as string | null,
      grade: updatedLot.grade as string | null,
      bags: updatedLot.bags as number | null,
      kg_per_bag: updatedLot.kg_per_bag as number | null,
      sample_allowance: updatedLot.sample_allowance as string | number | null,
      net_wt: updatedLot.net_wt as string | number | null,
      mf_date: updatedLot.mf_date as string | null,
      bag_type: updatedLot.bag_type as string | null,
      chest_type: updatedLot.chest_type as string | null,
      chest_numbers: updatedLot.chest_numbers as string | null,
      moisture_level: updatedLot.moisture_level as string | number | null,
      state: updatedLot.state as string | null,
    },
  };
}

export type MarkReprintResult =
  | { ok: true; row: Pick<LotRow, "state" | "sample_allowance" | "net_wt">; notice: string }
  | { ok: false; error: string };

export async function markReprint(lotId: string, saleId: string, formData: FormData): Promise<MarkReprintResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-dispatch-detail"]);
  const editError = await dispatchEditError(supabase, saleId, profile.factory_id, profile.role);
  if (editError) return { ok: false, error: editError };
  const { data: lot, error: lotError } = await supabase
    .from("auction_lots")
    .select("id, invoice_no, state, unsold, bags, kg_per_bag, gross_wt, sample_allowance, net_wt")
    .eq("id", lotId)
    .eq("sale_id", saleId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (lotError) return { ok: false, error: friendlyError(lotError) };
  if (!lot) return { ok: false, error: "Lot not found." };
  if (!["acknowledged", "valued", "sold"].includes(lot.state as string))
    return { ok: false, error: "Only an acknowledged or sales-stage lot can be marked un-sold." };
  const contractBlocked = await unsoldBlockedReason(supabase, profile.factory_id, saleId);
  if (contractBlocked) return { ok: false, error: contractBlocked };
  const existingSample = Math.max(0, Number(lot.sample_allowance ?? 0));
  const additionalSample = Math.max(0, num(formData.get("additional_sample_kg")) || 0);
  const cumulativeSample = Number((existingSample + additionalSample).toFixed(2));
  const bagGross = Number(lot.bags ?? 0) * Number(lot.kg_per_bag ?? 0);
  const baseGross = Number(lot.gross_wt ?? 0) || bagGross || Number(lot.net_wt ?? 0) + existingSample;
  const nextNet = Number(Math.max(0, baseGross - cumulativeSample).toFixed(2));
  const { data: updatedLot, error: updateError } = await supabase
    .from("auction_lots")
    .update({ unsold: true, sample_allowance: cumulativeSample, net_wt: nextNet })
    .eq("id", lotId)
    .eq("sale_id", saleId)
    .eq("factory_id", profile.factory_id)
    .select("state, sample_allowance, net_wt")
    .maybeSingle();
  if (updateError || !updatedLot) return { ok: false, error: updateError ? friendlyError(updateError) : "Lot not found." };
  const { error: auditError } = await writeAudit(supabase, profile.factory_id, {
    saleId,
    lotId,
    action: "Manual un-sold",
    detail: `Invoice ${formatFourDigitNo(lot.invoice_no as string)} was manually marked un-sold. An additional ${additionalSample.toFixed(2)} kg sample was deducted; cumulative sample allowance is ${cumulativeSample.toFixed(2)} kg and remaining net weight is ${nextNet.toFixed(2)} kg.`,
    reason: "Owner manually marked the lot un-sold.",
    actor: profile.name,
  });
  if (auditError) {
    const { error: rollbackError } = await supabase
      .from("auction_lots")
      .update({ unsold: lot.unsold, sample_allowance: lot.sample_allowance, net_wt: lot.net_wt })
      .eq("id", lotId)
      .eq("sale_id", saleId)
      .eq("factory_id", profile.factory_id)
      .eq("unsold", true);
    if (rollbackError) return { ok: false, error: "The lot was marked un-sold, but its audit entry could not be saved. Review this dispatch invoice before retrying." };
    return { ok: false, error: friendlyError(auditError) };
  }
  const synced = await syncDispatchStatusFromLots(supabase, saleId, profile.factory_id);
  if (!synced.ok) return synced;
  revalidatePath(`${AUC}/reprints`);
  return {
    ok: true,
    notice: "Lot marked un-sold.",
    row: {
      state: updatedLot.state as string | null,
      sample_allowance: updatedLot.sample_allowance as string | number | null,
      net_wt: updatedLot.net_wt as string | number | null,
    },
  };
}

/**
 * What to STORE as a registered lot's invoice number.
 *
 * A broker prints the bare sequence ("0901"); the factory numbers the same
 * invoice with its index-cycle prefix ("26I02-0901"). Registering a lot the
 * system had no record of used to store the bare number, so it read as a
 * different invoice from every sibling on the same dispatch invoice — the same
 * bug the acknowledgement ingest already fixes with its group-prefix scan.
 *
 * The prefix is taken from whatever the sale group already uses; matching is
 * unaffected either way, since invoiceMatchKey compares prefix-blind.
 */
function storedInvoiceNo(
  invoiceNo: string,
  groupLots: readonly { sale_id: string; invoice_no: string | null }[],
  groupIds: readonly string[],
): string {
  const prefix = groupLots
    .filter((lot) => groupIds.includes(lot.sale_id))
    .map((lot) => parseCompositeInvoiceNo(lot.invoice_no)?.prefix)
    .find(Boolean);
  const seq = formatFourDigitNo(invoiceSeqOf(invoiceNo));
  return prefix ? buildCompositeInvoiceNo(prefix, seq) : seq;
}

/**
 * Declares a not-acknowledged acknowledgement lot to BE a re-print.
 *
 * An invoice the broker catalogued that this system has no record of is not
 * evidence of a re-print — the operator is. When they know which sale it was
 * first offered in, that sale's lot is created here so the chain reads the same
 * way as one the documents produced; when they don't, the lot is simply flagged.
 */
export async function registerLotReprint(saleId: string, invoiceNo: string, formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-documents", "auction-sale-detail"]);
  if (profile.role !== "owner") return { ok: false, error: "Only the owner can register a re-print." };

  const { data: invoice, error: invoiceError } = await supabase
    .from("auction_sales")
    .select("id, broker_id, sale_no, target_sale_no")
    .eq("id", saleId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (invoiceError) return { ok: false, error: friendlyError(invoiceError) };
  if (!invoice) return { ok: false, error: "Dispatch invoice not found." };

  const matchKey = invoiceMatchKey(invoiceNo);
  const { data: brokerLots, error: brokerLotsError } = await supabase
    .from("auction_lots")
    .select(`id, sale_id, invoice_no, grade, bags, kg_per_bag, gross_wt, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, reprint, auction_sales!inner(broker_id)`)
    .eq("factory_id", profile.factory_id)
    .eq("auction_sales.broker_id", invoice.broker_id as string);
  if (brokerLotsError) return { ok: false, error: friendlyError(brokerLotsError) };
  const sameInvoice = (brokerLots ?? []).filter((row) => invoiceMatchKey(row.invoice_no as string) === matchKey);
  const groupIds = await saleGroupIds(supabase, profile.factory_id, saleId);
  // The lot this sale's acknowledgement created, if it has been confirmed yet.
  const currentLot = sameInvoice.find((row) => groupIds.includes(row.sale_id as string));
  if (currentLot?.reprint) return { ok: false, error: "This invoice is already registered as a re-print." };

  const firstSaleNo = formatSaleNo(str(formData.get("first_sale_no")));
  const firstSaleDate = str(formData.get("first_sale_date")) || null;
  const grade = currentLot?.grade ?? str(formData.get("grade"));
  const netWt = Number(currentLot?.net_wt ?? num(formData.get("net_wt")) ?? 0);
  if (!grade) return { ok: false, error: "The acknowledgement row has no grade to register." };

  // Same ordering rule registerLotSkippedSale applies: a re-print was offered
  // BEFORE the sale acknowledging it now.
  if (firstSaleNo) {
    const acknowledgedSaleNo = formatSaleNo((invoice.target_sale_no as string | null) || (invoice.sale_no as string | null));
    const firstKey = Number(saleNoKey(firstSaleNo));
    const acknowledgedKey = Number(saleNoKey(acknowledgedSaleNo));
    if (Number.isFinite(firstKey) && Number.isFinite(acknowledgedKey) && firstKey >= acknowledgedKey) {
      return { ok: false, error: `The first sale must be earlier than sale ${acknowledgedSaleNo}, which is acknowledging it.` };
    }
  }

  // An earlier lot for this invoice IS the re-print source — never create a second.
  const existingSource = sameInvoice.find((row) => !groupIds.includes(row.sale_id as string));
  let sourceLotId = existingSource?.id as string | undefined;
  let realignedSaleNo: string | null = null;

  if (!sourceLotId) {
    const { data: brokerInvoices, error: brokerInvoiceError } = await supabase
      .from("auction_sales")
      .select("id, sale_no, target_sale_no, entry_source")
      .eq("factory_id", profile.factory_id)
      .eq("sale_kind", "dispatch")
      .eq("broker_id", invoice.broker_id as string);
    if (brokerInvoiceError) return { ok: false, error: friendlyError(brokerInvoiceError) };
    let sourceSaleId = (brokerInvoices ?? []).find((row) =>
      firstSaleNo
        ? saleNoMatches((row.target_sale_no as string | null) || (row.sale_no as string | null), firstSaleNo)
        : row.entry_source === "reprint-register" && !row.target_sale_no,
    )?.id as string | undefined;

    if (!sourceSaleId) {
      const prefix = parseCompositeInvoiceNo(invoice.sale_no as string | null)?.prefix;
      if (!prefix) return { ok: false, error: "This dispatch invoice has no number prefix to open the earlier sale under." };
      const { data: createdInvoice, error: createInvoiceError } = await supabase
        .from("auction_sales")
        .insert({
          factory_id: profile.factory_id,
          broker_id: invoice.broker_id,
          sale_no: await nextDispatchNo(supabase, profile.factory_id, prefix),
          target_sale_no: firstSaleNo || null,
          sale_date: firstSaleDate,
          sale_kind: "dispatch",
          status: "invoiced",
          entry_source: "reprint-register",
        })
        .select("id")
        .single();
      if (createInvoiceError || !createdInvoice) return { ok: false, error: friendlyError(createInvoiceError ?? { message: "Could not open the earlier sale." }) };
      sourceSaleId = createdInvoice.id as string;
    } else if (firstSaleDate) {
      await supabase
        .from("auction_sales")
        .update({ sale_date: firstSaleDate })
        .eq("id", sourceSaleId)
        .eq("factory_id", profile.factory_id);
    }

    const { data: sourceLot, error: sourceLotError } = await supabase
      .from("auction_lots")
      .insert({
        factory_id: profile.factory_id,
        sale_id: sourceSaleId,
        // Prefix taken from the whole group, not `sameInvoice` — that only
        // holds this invoice's own rows, which are exactly what is missing.
        invoice_no: currentLot?.invoice_no ?? storedInvoiceNo(invoiceNo, brokerLots ?? [], groupIds),
        provisional_sale_no: firstSaleNo || null,
        grade,
        bags: currentLot?.bags ?? null,
        kg_per_bag: currentLot?.kg_per_bag ?? null,
        gross_wt: currentLot?.gross_wt ?? null,
        sample_allowance: currentLot?.sample_allowance ?? null,
        net_wt: netWt,
        ...copiedEstateInvoiceFields(currentLot),
        state: "invoiced",
        reprint: true,
        reprint_registered: true,
        lot_source: "acknowledgement",
      })
      .select("id")
      .single();
    if (sourceLotError || !sourceLot) return { ok: false, error: friendlyError(sourceLotError ?? { message: "Could not create the earlier sale's lot." }) };
    sourceLotId = sourceLot.id as string;
  } else {
    // The invoice is already in the system; only its flags were missing. Without
    // this the command wrote an audit line and nothing else, so the lot never
    // became a re-print and the acknowledgement still could not place it.
    const { error: sourceUpdateError } = await supabase
      .from("auction_lots")
      .update({
        reprint: true,
        reprint_registered: true,
        // The operator has just stated which sale this was offered in. The book
        // may have recorded something later (its "Next Sale No." is where the
        // lot moved to, not where it went out), and that is what put a sale
        // AFTER this one on a lot that came before it.
        ...(firstSaleNo ? { provisional_sale_no: firstSaleNo } : {}),
      })
      .eq("id", sourceLotId)
      .eq("factory_id", profile.factory_id);
    if (sourceUpdateError) return { ok: false, error: friendlyError(sourceUpdateError) };

    // The Invoice Overview reads its Sale No. off the dispatch invoice, so the
    // correction is invisible there unless the invoice moves too. Only when it
    // holds nothing else: its number is shared, and dragging siblings to a sale
    // the operator never mentioned is not a correction.
    const sourceSaleId = existingSource?.sale_id as string | undefined;
    if ((firstSaleNo || firstSaleDate) && sourceSaleId) {
      const { count } = await supabase
        .from("auction_lots")
        .select("id", { count: "exact", head: true })
        .eq("factory_id", profile.factory_id)
        .eq("sale_id", sourceSaleId);
      if ((count ?? 0) <= 1) {
        await supabase
          .from("auction_sales")
          .update({
            ...(firstSaleNo ? { target_sale_no: firstSaleNo } : {}),
            // The planned sale date belongs with the sale number: leaving the
            // book's date against a corrected number describes a sale that
            // never ran on that day.
            ...(firstSaleDate ? { sale_date: firstSaleDate } : {}),
          })
          .eq("id", sourceSaleId)
          .eq("factory_id", profile.factory_id);
        realignedSaleNo = firstSaleNo || null;
      }
    }
  }

  if (currentLot) {
    const { error: updateError } = await supabase
      .from("auction_lots")
      .update({ reprint: true, reprint_registered: true, reprint_source_lot_id: sourceLotId })
      .eq("id", currentLot.id as string)
      .eq("factory_id", profile.factory_id);
    if (updateError) return { ok: false, error: friendlyError(updateError) };
  }

  await writeAudit(supabase, profile.factory_id, {
    saleId,
    lotId: (currentLot?.id as string) ?? sourceLotId,
    action: "Re-print registered",
    detail: `Invoice ${formatFourDigitNo(invoiceNo)} was registered as a re-print${firstSaleNo ? `, first offered in sale ${firstSaleNo}` : " with no earlier sale recorded"}${firstSaleDate ? ` on ${firstSaleDate}` : ""}.`,
    reason: str(formData.get("reason")) || "Catalogued by the broker but not present in this system.",
    actor: profile.name,
  });

  revalidatePath(`${AUC}/${saleId}`);
  revalidatePath(`${AUC}/reprints`);
  revalidatePath(`${AUC}/invoices`);
  return {
    ok: true,
    notice: firstSaleNo
      ? `Registered as a re-print first offered in sale ${firstSaleNo}${firstSaleDate ? ` on ${firstSaleDate}` : ""}.${realignedSaleNo ? ` The earlier invoice now reads sale ${realignedSaleNo}.` : ""}`
      : "Registered as a re-print.",
  };
}

/**
 * Declares an acknowledgement lot to have SKIPPED a sale.
 *
 * The broker sometimes catalogues a lot in a later sale than the one it was
 * dispatched to. When the earlier sale predates this system there is no lot to
 * carry forward from, so the operator names that sale here and the missing
 * origin row is created in it — the same shape resolveAckCarryForward would
 * have found on its own, so the two paths converge on identical data.
 *
 * Deliberately NOT a re-print: nothing was offered and left unsold. The origin
 * row is created already `acknowledged` (the broker has now catalogued it) and
 * carries `skipped_sale_no` = the sale it surfaced in; the row in the current
 * sale is a normal lot flagged `skipped_sale`.
 */
export async function registerLotSkippedSale(saleId: string, invoiceNo: string, formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-documents", "auction-sale-detail"]);
  if (profile.role !== "owner") return { ok: false, error: "Only the owner can register a skipped sale." };

  const dispatchedSaleNo = formatSaleNo(str(formData.get("dispatched_sale_no")));
  if (!dispatchedSaleNo) return { ok: false, error: "Give the sale this lot was originally dispatched to." };

  const { data: invoice, error: invoiceError } = await supabase
    .from("auction_sales")
    .select("id, broker_id, sale_no, target_sale_no")
    .eq("id", saleId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (invoiceError) return { ok: false, error: friendlyError(invoiceError) };
  if (!invoice) return { ok: false, error: "Dispatch invoice not found." };

  const acknowledgedSaleNo = formatSaleNo((invoice.target_sale_no as string | null) || (invoice.sale_no as string | null));
  // Strictly EARLIER, not merely different: a skipped sale means the broker held
  // the lot back and catalogued it later, so an equal or later number describes
  // something that cannot have happened. saleNoMatches only answers "same", so
  // the ordering is compared on the numeric key both screens sort by.
  const dispatchedKey = Number(saleNoKey(dispatchedSaleNo));
  const acknowledgedKey = Number(saleNoKey(acknowledgedSaleNo));
  if (!Number.isFinite(dispatchedKey) || !Number.isFinite(acknowledgedKey)) {
    return { ok: false, error: "This dispatch invoice has no sale number to compare against." };
  }
  if (dispatchedKey >= acknowledgedKey) {
    return { ok: false, error: `The dispatched sale must be earlier than sale ${acknowledgedSaleNo}, which is acknowledging it.` };
  }

  const matchKey = invoiceMatchKey(invoiceNo);
  const { data: brokerLots, error: brokerLotsError } = await supabase
    .from("auction_lots")
    .select(`id, sale_id, invoice_no, grade, bags, kg_per_bag, gross_wt, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, state, skipped_sale, auction_sales!inner(broker_id)`)
    .eq("factory_id", profile.factory_id)
    .eq("auction_sales.broker_id", invoice.broker_id as string);
  if (brokerLotsError) return { ok: false, error: friendlyError(brokerLotsError) };
  const sameInvoice = (brokerLots ?? []).filter((row) => invoiceMatchKey(row.invoice_no as string) === matchKey);
  const groupIds = await saleGroupIds(supabase, profile.factory_id, saleId);
  const currentLot = sameInvoice.find((row) => groupIds.includes(row.sale_id as string));
  if (currentLot?.skipped_sale) return { ok: false, error: "This invoice is already registered as a skipped sale." };

  // An earlier lot for this invoice IS the origin — never create a second.
  const existingOrigin = sameInvoice.find((row) => !groupIds.includes(row.sale_id as string));
  let originLotId = existingOrigin?.id as string | undefined;

  const grade = currentLot?.grade ?? str(formData.get("grade"));
  const netWt = Number(currentLot?.net_wt ?? num(formData.get("net_wt")) ?? 0);
  if (!grade) return { ok: false, error: "The acknowledgement row has no grade to register." };

  // Declared out here so the dispatch-status re-derivation below can see it.
  let originSaleId: string | undefined;

  if (!originLotId) {
    const { data: brokerInvoices, error: brokerInvoiceError } = await supabase
      .from("auction_sales")
      .select("id, sale_no, target_sale_no")
      .eq("factory_id", profile.factory_id)
      .eq("sale_kind", "dispatch")
      .eq("broker_id", invoice.broker_id as string);
    if (brokerInvoiceError) return { ok: false, error: friendlyError(brokerInvoiceError) };
    originSaleId = (brokerInvoices ?? []).find((row) =>
      saleNoMatches((row.target_sale_no as string | null) || (row.sale_no as string | null), dispatchedSaleNo),
    )?.id as string | undefined;

    if (!originSaleId) {
      const prefix = parseCompositeInvoiceNo(invoice.sale_no as string | null)?.prefix;
      if (!prefix) return { ok: false, error: "This dispatch invoice has no number prefix to open the earlier sale under." };
      const { data: createdInvoice, error: createInvoiceError } = await supabase
        .from("auction_sales")
        .insert({
          factory_id: profile.factory_id,
          broker_id: invoice.broker_id,
          sale_no: await nextDispatchNo(supabase, profile.factory_id, prefix),
          target_sale_no: dispatchedSaleNo,
          sale_kind: "dispatch",
          status: "invoiced",
          entry_source: "reprint-register",
        })
        .select("id")
        .single();
      if (createInvoiceError || !createdInvoice) return { ok: false, error: friendlyError(createInvoiceError ?? { message: "Could not open the earlier sale." }) };
      originSaleId = createdInvoice.id as string;
    }

    const { data: originLot, error: originLotError } = await supabase
      .from("auction_lots")
      .insert({
        factory_id: profile.factory_id,
        sale_id: originSaleId,
        invoice_no: currentLot?.invoice_no ?? storedInvoiceNo(invoiceNo, brokerLots ?? [], groupIds),
        provisional_sale_no: dispatchedSaleNo,
        grade,
        bags: currentLot?.bags ?? null,
        kg_per_bag: currentLot?.kg_per_bag ?? null,
        gross_wt: currentLot?.gross_wt ?? null,
        sample_allowance: currentLot?.sample_allowance ?? null,
        net_wt: netWt,
        ...copiedEstateInvoiceFields(currentLot),
        // Already acknowledged: this document is the acknowledgement.
        state: "acknowledged",
        skipped_sale: true,
        skipped_sale_no: acknowledgedSaleNo || null,
        lot_source: "acknowledgement",
      })
      .select("id")
      .single();
    if (originLotError || !originLot) return { ok: false, error: friendlyError(originLotError ?? { message: "Could not create the earlier sale's lot." }) };
    originLotId = originLot.id as string;
  } else {
    const { error: originUpdateError } = await supabase
      .from("auction_lots")
      .update({
        ...(existingOrigin?.state === "invoiced" ? { state: "acknowledged" } : {}),
        skipped_sale: true,
        skipped_sale_no: acknowledgedSaleNo || null,
      })
      .eq("id", originLotId)
      .eq("factory_id", profile.factory_id);
    if (originUpdateError) return { ok: false, error: friendlyError(originUpdateError) };
    originSaleId = existingOrigin?.sale_id as string | undefined;
  }

  // The origin lot is acknowledged the moment it is written, so its broker
  // invoice must not be left sitting at `invoiced` — the same re-derivation the
  // acknowledgement confirm path runs for every sale it touches.
  if (originSaleId) {
    await supabase
      .from("auction_sales")
      .update({ status: "catalogued" })
      .eq("id", originSaleId)
      .eq("factory_id", profile.factory_id)
      .in("status", ["draft", "dispatched", "invoiced", "grn"]);
    await syncDispatchForBrokerInvoice(supabase, originSaleId, profile.factory_id);
  }

  if (currentLot) {
    const { error: updateError } = await supabase
      .from("auction_lots")
      // `reprint` is left alone: the two facts are independent, and this row may
      // already have been registered as a re-print. The link goes in the
      // skipped-sale column so nothing counts it as a re-print.
      .update({ skipped_sale: true, skipped_source_lot_id: originLotId })
      .eq("id", currentLot.id as string)
      .eq("factory_id", profile.factory_id);
    if (updateError) return { ok: false, error: friendlyError(updateError) };
  }

  await writeAudit(supabase, profile.factory_id, {
    saleId,
    lotId: (currentLot?.id as string) ?? originLotId,
    action: "Skipped sale registered",
    detail: `Invoice ${formatFourDigitNo(invoiceNo)} was dispatched to sale ${dispatchedSaleNo} but catalogued in sale ${acknowledgedSaleNo || "—"}. The earlier sale's lot is recorded as acknowledged and flagged as a skipped sale.`,
    reason: str(formData.get("reason")) || "Catalogued by the broker in a later sale than the one it was dispatched to.",
    actor: profile.name,
  });

  revalidatePath(`${AUC}/${saleId}`);
  return { ok: true, notice: `Registered as dispatched to sale ${dispatchedSaleNo}, acknowledged in sale ${acknowledgedSaleNo || "—"}.` };
}

type GroupInvoice = {
  id: string;
  sale_no: string;
  target_sale_no: string | null;
  broker_id: string;
  selling_mark_id: string | null;
  status: string;
  sale_date: string | null;
  dispatch_date: string | null;
  bundled_dispatch_id: string | null;
};

async function openDispatchInvoiceForMark(
  supabase: Supa,
  factoryId: string,
  invoices: GroupInvoice[],
  markId: string,
  dispatchDate: string | null,
): Promise<GroupInvoice | null> {
  const sibling = invoices.find((invoice) => invoice.dispatch_date === dispatchDate) ?? invoices[0];
  if (!sibling) return null;
  const prefix = parseCompositeInvoiceNo(sibling.sale_no)?.prefix;
  if (!prefix) return null;
  const { data, error } = await supabase
    .from("auction_sales")
    .insert({
      factory_id: factoryId,
      broker_id: sibling.broker_id,
      sale_no: await nextDispatchNo(supabase, factoryId, prefix),
      sale_kind: "dispatch",
      entry_source: "invoice",
      status: sibling.status,
      target_sale_no: sibling.target_sale_no,
      sale_date: sibling.sale_date,
      dispatch_date: dispatchDate ?? sibling.dispatch_date,
      selling_mark_id: markId,
      bundled_dispatch_id: sibling.bundled_dispatch_id,
    })
    .select("id, sale_no, target_sale_no, broker_id, selling_mark_id, status, sale_date, dispatch_date, bundled_dispatch_id")
    .single();
  if (error || !data) return null;
  const created = data as GroupInvoice;
  if (created.bundled_dispatch_id) {
    await supabase.from("auction_bundled_dispatch_invoices").insert({
      factory_id: factoryId,
      bundled_dispatch_id: created.bundled_dispatch_id,
      broker_invoice_id: created.id,
    });
  }
  return created;
}

/**
 * The third answer to an acknowledgement row this system has no invoice for:
 * it belongs to THIS sale and was simply never entered. The lot is created on
 * the dispatch invoice of this sale that already carries the broker and the
 * mark the acknowledgement prints, so it reconciles like any other invoice.
 */
export async function registerLotsInSale(saleId: string, invoiceNos: string[]): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-documents", "auction-sale-detail"]);
  if (profile.role !== "owner") return { ok: false, error: "Only the owner can add an acknowledged invoice to this sale." };
  if (invoiceNos.length === 0) return { ok: false, error: "Select the acknowledgement rows to add." };

  const groupIds = await saleGroupIds(supabase, profile.factory_id, saleId);
  const { data: groupInvoices, error: groupError } = await supabase
    .from("auction_sales")
    .select("id, sale_no, target_sale_no, broker_id, selling_mark_id, status, sale_date, dispatch_date, bundled_dispatch_id")
    .in("id", groupIds);
  if (groupError) return { ok: false, error: friendlyError(groupError) };
  const invoices = (groupInvoices ?? []) as GroupInvoice[];
  const saleNo = formatSaleNo(invoices[0]?.target_sale_no || invoices[0]?.sale_no || null);

  const { data: staged, error: stagedError } = await supabase
    .from("doc_imports")
    .select("parsed_json")
    .eq("doc_type", "acknowledgement")
    .eq("status", "parsed")
    .in("sale_id", groupIds)
    .maybeSingle();
  if (stagedError) return { ok: false, error: friendlyError(stagedError) };
  const ackLots = ((staged?.parsed_json as { lots?: AckLot[] } | null)?.lots ?? []);
  if (ackLots.length === 0) return { ok: false, error: "The staged acknowledgement for this sale could not be read." };

  const { data: markRows } = await supabase.from("marks").select("id, code, name");
  const markByLabel = new Map<string, string>();
  for (const mark of markRows ?? []) {
    markByLabel.set((mark.code as string).toUpperCase(), mark.id as string);
    if (mark.name) markByLabel.set((mark.name as string).toUpperCase(), mark.id as string);
  }

  const { data: groupLots } = await supabase.from("auction_lots").select("invoice_no").in("sale_id", groupIds);
  const groupPrefix = (groupLots ?? [])
    .map((lot) => parseCompositeInvoiceNo(lot.invoice_no as string | null)?.prefix)
    .find(Boolean) ?? null;

  const aliases = await gradeAliasMap(supabase, profile.factory_id);
  const rows: Record<string, unknown>[] = [];
  for (const invoiceNo of invoiceNos) {
    const ackLot = ackLots.find((lot) => formatFourDigitNo(lot.invoiceNo) === formatFourDigitNo(invoiceNo));
    if (!ackLot) return { ok: false, error: `Invoice ${formatFourDigitNo(invoiceNo)} is not on the staged acknowledgement.` };
    const markId = markByLabel.get(ackLot.markCode.toUpperCase()) ?? markByLabel.get(ackLot.markName.toUpperCase());
    if (!markId) return { ok: false, error: `Selling mark ${ackLot.markCode} is not registered, so invoice ${formatFourDigitNo(invoiceNo)} cannot be placed.` };
    // A mark this sale has no dispatch invoice for yet gets one, alongside the
    // sale's existing invoices: same broker, same dispatch, its own mark.
    const target = invoices.find((invoice) => invoice.selling_mark_id === markId)
      ?? await openDispatchInvoiceForMark(supabase, profile.factory_id, invoices, markId, toISODate(ackLot.dispatchDate));
    if (!target) {
      return {
        ok: false,
        error: `Could not open a dispatch invoice for ${ackLot.markCode} in this sale. Create one, then add invoice ${formatFourDigitNo(invoiceNo)}.`,
      };
    }
    if (!invoices.includes(target)) invoices.push(target);
    const stored = formatFourDigitNo(ackLot.invoiceNo);
    rows.push({
      factory_id: profile.factory_id,
      sale_id: target.id,
      mark_id: markId,
      invoice_no: groupPrefix ? buildCompositeInvoiceNo(groupPrefix, stored) : stored,
      provisional_sale_no: saleNo,
      grade: canonicalGrade(ackLot.grade, aliases),
      bags: ackLot.bags,
      kg_per_bag: ackLot.kgPerBag,
      net_wt: ackLot.netWt,
      state: "invoiced",
      lot_source: "acknowledgement",
    });
  }

  const { data: created, error: createError } = await supabase.from("auction_lots").insert(rows).select("id, sale_id, invoice_no");
  if (createError) return { ok: false, error: friendlyError(createError) };
  const createdLots = (created ?? []) as { id: string; sale_id: string; invoice_no: string }[];
  if (createdLots.length > 0) {
    const { error: linkError } = await supabase.from("lot_invoices").insert(
      createdLots.map((lot) => ({ factory_id: profile.factory_id, lot_id: lot.id, invoice_no: formatFourDigitNo(lot.invoice_no) })),
    );
    if (linkError) return { ok: false, error: friendlyError(linkError) };
  }
  for (const lot of createdLots) {
    await writeAudit(supabase, profile.factory_id, {
      saleId: lot.sale_id,
      lotId: lot.id,
      action: "Invoice added from acknowledgement",
      detail: `Invoice ${formatFourDigitNo(lot.invoice_no)} was catalogued by the broker in sale ${saleNo || "—"} but had never been entered. The lot was created on this sale's dispatch invoice for its selling mark.`,
      reason: "Declared by the operator on the acknowledgement review as belonging to this sale.",
      actor: profile.name,
    });
  }

  revalidatePath(`${AUC}/${saleId}`);
  return { ok: true, notice: `${createdLots.length} invoice${createdLots.length === 1 ? "" : "s"} added to sale ${saleNo || "—"}.` };
}

/** Registers a pre-existing lot as the root of a historic re-print chain.
 * A later broker-invoice lot using the same invoice number will link to it via
 * the normal re-print source resolver. */
export async function registerHistoricReprint(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-reprints"]);
  if (profile.role !== "owner") return { ok: false, error: "Only the owner can register a historic re-print." };

  const lotId = str(formData.get("lot_id"));
  const additionalSample = Math.max(0, num(formData.get("additional_sample_kg")) || 0);
  const reason = str(formData.get("reason")) || "Historic re-print entered manually.";
  if (!lotId) return { ok: false, error: "Select the historic lot to register." };

  const { data: lot, error: lotError } = await supabase
    .from("auction_lots")
    .select("id, sale_id, invoice_no, state, bags, kg_per_bag, gross_wt, sample_allowance, net_wt, reprint_source_lot_id, sale_lines(id)")
    .eq("id", lotId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (lotError) return { ok: false, error: friendlyError(lotError) };
  if (!lot) return { ok: false, error: "The selected historic lot was not found." };
  const invoiceNo = formatFourDigitNo(lot.invoice_no as string | null);
  if (!invoiceNo) return { ok: false, error: "A historic re-print needs an invoice number so its later reuse can be linked." };
  if (lot.reprint_source_lot_id) return { ok: false, error: "This lot is already part of a re-print chain." };
  if (!["acknowledged", "valued"].includes(lot.state as string)) {
    return { ok: false, error: "Only an acknowledged or valued lot can be registered as a historic re-print." };
  }
  if (((lot.sale_lines as unknown as { id: string }[] | null) ?? []).length > 0) {
    return { ok: false, error: "A lot with a recorded sale cannot be registered as a re-print." };
  }

  const existingSample = Math.max(0, Number(lot.sample_allowance ?? 0));
  const cumulativeSample = Number((existingSample + additionalSample).toFixed(2));
  const bagGross = Number(lot.bags ?? 0) * Number(lot.kg_per_bag ?? 0);
  const baseGross = Number(lot.gross_wt ?? 0) || bagGross || Number(lot.net_wt ?? 0) + existingSample;
  const nextNet = Number(Math.max(0, baseGross - cumulativeSample).toFixed(2));
  const { data: updatedLot, error: updateError } = await supabase
    .from("auction_lots")
    .update({ reprint: true, sample_allowance: cumulativeSample, net_wt: nextNet })
    .eq("id", lot.id)
    .eq("sale_id", lot.sale_id)
    .eq("factory_id", profile.factory_id)
    .eq("state", lot.state as string)
    .select("id")
    .maybeSingle();
  if (updateError) return { ok: false, error: friendlyError(updateError) };
  if (!updatedLot) return { ok: false, error: "The historic lot changed before it could be registered as a re-print." };

  const { error: auditError } = await writeAudit(supabase, profile.factory_id, {
    saleId: lot.sale_id as string,
    lotId: lot.id as string,
    action: "Historic manual re-print",
    detail: `Invoice ${invoiceNo} was registered as a historic re-print. Sample allowance is ${cumulativeSample.toFixed(2)} kg and remaining net weight is ${nextNet.toFixed(2)} kg.`,
    reason,
    actor: profile.name,
  });
  if (auditError) {
    const { error: rollbackError } = await supabase
      .from("auction_lots")
      .update({ reprint: false, sample_allowance: lot.sample_allowance, net_wt: lot.net_wt })
      .eq("id", lot.id)
      .eq("sale_id", lot.sale_id)
      .eq("factory_id", profile.factory_id)
      .eq("reprint", true);
    if (rollbackError) return { ok: false, error: "The historic re-print was saved but its audit entry could not be created. Review the Dispatch Invoice before retrying." };
    return { ok: false, error: friendlyError(auditError) };
  }

  revalidatePath(`${AUC}/reprints`);
  return {
    ok: true,
    notice: `Invoice ${invoiceNo} registered as a historic re-print.`,
    invalidate: [
      { kind: "all", key: "auction.reprint-overview" },
      { kind: "exact", resource: { key: "auction.dispatch-lots", params: { saleId: lot.sale_id as string } } },
    ],
  };
}

/**
 * Registers a re-print the factory already had outstanding when it started
 * using this system — a lot from a sale that predates every record here.
 *
 * It creates a REAL lot under a REAL Dispatch Invoice, entered exactly the way
 * an ordinary lot invoice is (same prefix resolution, same grade and kg/bag
 * rules, same numbering), and only then moves it to `re-print`. That is the
 * whole point: once the lot exists in `re-print`, the acknowledgement
 * carry-forward resolver already links a later broker catalogue row to it as a
 * re-print child through `reprint_source_lot_id`, so nothing in the ACK,
 * valuation, contract, or settlement path needs to know this register exists.
 * A parallel "outstanding re-prints" table would have needed exactly that.
 *
 * Its Dispatch Invoice is stamped `entry_source = 'reprint-register'` so the
 * operator can see it was entered here rather than dispatched.
 */
export async function registerOutstandingReprint(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-reprints"]);
  if (profile.role !== "owner") return { ok: false, error: "Only the owner can register an outstanding re-print." };

  const resolved = await resolveBrokerInvoiceForLot(formData, { entrySource: "reprint-register" });
  if (!resolved.ok) return { ok: false, error: resolved.error };
  if ("pending" in resolved) {
    return { ok: true, notice: "Sent for supervisor approval — this prefix isn't the active one." };
  }

  const created = await createDispatchedLotForList(resolved.saleId, formData);
  if (!created.ok) {
    // Same cleanup contract as the Invoice Overview create: a lot can only be
    // validated once its parent exists, so a rejected entry would otherwise
    // strand the dispatch invoice this call just opened.
    if (resolved.created) {
      const discarded = await discardEmptyBrokerInvoice(resolved.saleId);
      if (!discarded) {
        return {
          ok: false,
          error: `${created.error} An empty dispatch invoice was left open — remove it from the dispatch invoice list.`,
        };
      }
    }
    return { ok: false, error: created.error };
  }
  if ("pending" in created) return { ok: true, notice: created.notice };

  const lotId = created.row.id;
  const invoiceNo = created.row.invoice_no ?? formatFourDigitNo(str(formData.get("invoice_no")));
  const reason = str(formData.get("reason")) || "Outstanding re-print entered at cutover.";
  // The dispatch invoice's target sale is the sale this re-print came out of —
  // that is what the operator enters on the form for a cutover entry.
  const originalSaleNo = formatSaleNo(str(formData.get("target_sale_no")));

  // The lot is born `invoiced` (or `shutout` when it is under the broker's
  // grade minimum). Neither is true of a re-print that is already sitting at
  // the broker, so it is moved on immediately, and any shutout reason the
  // threshold check attached goes with it. No extra sample is deducted here:
  // the sample weight entered on the form is what has ALREADY been taken, and
  // createDispatchedLotForList has applied it to net weight.
  // A re-print carries TWO sale numbers: the sale it was first printed for
  // (provisional, already stamped from the dispatch invoice) and the sale it
  // actually sold in. The second is optional at cutover — an outstanding
  // re-print may not have sold yet — and is recorded on the lot itself so the
  // chain can state it before any child lot exists.
  const soldSaleNo = formatSaleNo(str(formData.get("sold_sale_no")));
  // A sale still ahead of this one cannot be where the lot already sold, and
  // writing it here would place the lot in that sale before its broker has
  // acknowledged anything. Only a later acknowledgement may carry it forward.
  if (soldSaleNo && originalSaleNo && Number(saleNoKey(soldSaleNo)) > Number(saleNoKey(originalSaleNo))) {
    await deleteTenantRow(supabase, "auction_lots", lotId);
    if (resolved.created) await discardEmptyBrokerInvoice(resolved.saleId);
    return {
      ok: false,
      error: `Sale ${soldSaleNo} has not happened yet. Leave the sold sale blank — the sale ${soldSaleNo} acknowledgement will carry this re-print forward.`,
    };
  }
  const { data: updatedLot, error: updateError } = await supabase
    .from("auction_lots")
    .update({ reprint: true, unsold: false, shutout: false, shutout_reason: null, final_sale_no: soldSaleNo || null })
    .eq("id", lotId)
    .eq("factory_id", profile.factory_id)
    .select("id, state")
    .maybeSingle();
  if (updateError || !updatedLot) {
    const rollback = await deleteTenantRow(supabase, "auction_lots", lotId);
    if (rollback.error) {
      return { ok: false, error: "The lot was created but could not be marked as a re-print, and could not be removed. Review the dispatch invoice before retrying." };
    }
    if (resolved.created) await discardEmptyBrokerInvoice(resolved.saleId);
    return { ok: false, error: updateError ? friendlyError(updateError) : "The lot could not be marked as a re-print." };
  }

  const { error: auditError } = await writeAudit(supabase, profile.factory_id, {
    saleId: resolved.saleId,
    lotId,
    action: "Outstanding re-print registered",
    detail: `Invoice ${invoiceNo} was registered as a re-print outstanding from before this system${originalSaleNo ? `, first offered in sale ${originalSaleNo}` : ""}${soldSaleNo ? ` and sold in sale ${soldSaleNo}` : ""}. A later acknowledgement listing this invoice will link to it as a re-print child.`,
    reason,
    actor: profile.name,
  });
  if (auditError) {
    const rollback = await deleteTenantRow(supabase, "auction_lots", lotId);
    if (rollback.error) {
      return { ok: false, error: "The re-print was registered but its audit entry could not be saved, and the lot could not be removed. Review the dispatch invoice before retrying." };
    }
    if (resolved.created) await discardEmptyBrokerInvoice(resolved.saleId);
    return { ok: false, error: friendlyError(auditError) };
  }

  // Re-run now that the lot is `re-print`: createDispatchedLotForList synced
  // the Dispatch Invoice while the lot was still `invoiced`, so without this the
  // invoice would keep a status its own lot contradicts — and, being left
  // open, would quietly absorb the next unrelated register entry.
  const synced = await syncDispatchStatusFromLots(supabase, resolved.saleId, profile.factory_id);
  if (!synced.ok) return synced;

  revalidatePath(`${AUC}/reprints`);
  return {
    ok: true,
    notice: `Invoice ${invoiceNo} registered as an outstanding re-print.`,
    invalidate: [
      { kind: "all", key: "auction.reprint-overview" },
      { kind: "all", key: "auction.invoice-overview" },
      { kind: "all", key: "auction.dispatches" },
      { kind: "exact", resource: { key: "auction.dispatch-lots", params: { saleId: resolved.saleId } } },
    ],
  };
}

/**
 * The Re-prints list's single `+ New` action. Both ways of getting a lot into
 * the re-print chain are entered from the same create panel, so the list keeps
 * exactly one creation control:
 *
 * - `outstanding` — the lot does not exist here at all (a re-print left over
 *   from before go-live). Enters it, then moves it to `re-print`.
 * - `historic` — the lot is already in the system and should become the ROOT
 *   of a re-print chain.
 */
export async function registerReprintEntry(formData: FormData): Promise<ListMutationResult> {
  return str(formData.get("mode")) === "historic"
    ? registerHistoricReprint(formData)
    : registerOutstandingReprint(formData);
}

export type CreateDispatchedLotResult =
  | { ok: true; row: LotRow; notice: string }
  | { ok: true; pending: true; notice: string }
  | { ok: false; error: string };

/** List-local create command. It returns the canonical saved row so the lot
 * list can update itself without an optimistic placeholder or route refresh. */
export async function createDispatchedLotForList(
  saleId: string,
  formData: FormData,
  options: { bypassPrefixId?: string } = {},
): Promise<CreateDispatchedLotResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-dispatch-detail", "auction-invoice-overview", "auction-bundled-dispatch-details", "auction-prefix-approvals"]);
  const rawInvoiceList = invoiceNumbers(formData);
  const rawInvoiceNo = rawInvoiceList[0] ?? "";
  const grade = str(formData.get("grade"));
  const bags = num(formData.get("bags"));
  const kgPerBag = num(formData.get("kg_per_bag"));
  const sampleKg = sampleAllowance(formData);
  if (!rawInvoiceNo) return { ok: false, error: "Invoice number is required." };
  if (!grade) return { ok: false, error: "Grade is required." };
  if (!(bags > 0) || !(kgPerBag > 0)) return { ok: false, error: "Bags and kg/bag must be positive." };
  const rangeError = lotRangeError({ bags, kgPerBag, sampleKg, moisture: moistureOf(formData) });
  if (rangeError) return { ok: false, error: rangeError };
  if (sampleKg >= bags * kgPerBag) return { ok: false, error: "Sample weight must be less than the gross lot weight." };
  const gradeRule = (await gradeRulesByCode(supabase, profile.factory_id, [grade])).get(grade);
  // The foreign key would reject this too, but only the caller knows which
  // value was typed — see gradeRulesByCode.
  if (!gradeRule) return { ok: false, error: notAnExisting(grade, "tea grade") };
  const minKgPerBag = gradeRule.minKgPerBag;
  if (minKgPerBag != null && minKgPerBag > 0 && kgPerBag < minKgPerBag) {
    return { ok: false, error: `kg/bag for grade ${grade} must be at least ${minKgPerBag.toFixed(2)} kg (factory minimum).` };
  }

  let prefixString: string;
  let needsPrefixApproval = false;
  let approvalPrefixId: string | null = null;
  if (options.bypassPrefixId) {
    const { data: prefixRow, error: prefixError } = await supabase
      .from("invoice_number_prefixes")
      .select("prefix")
      .eq("id", options.bypassPrefixId)
      .eq("factory_id", profile.factory_id)
      .maybeSingle();
    if (prefixError) return { ok: false, error: friendlyError(prefixError) };
    if (!prefixRow) return { ok: false, error: "Unknown invoice number prefix." };
    prefixString = prefixRow.prefix as string;
  } else {
    const requestedPrefixId = str(formData.get("prefix_id")) || undefined;
    // As in updateLot: a prefix typed into the number is a real request.
    const requestedPrefix = parseCompositeInvoiceNo(rawInvoiceNo)?.prefix;
    const prefixResult = await resolveInvoicePrefix({
      supabase, factoryId: profile.factory_id, category: "regular_invoice", role: profile.role, requestedPrefixId, requestedPrefix,
    });
    if (!prefixResult.ok) return { ok: false, error: prefixResult.error };
    // The lot is created either way and is visible straight away; an
    // abnormal prefix only adds an approval request against it, raised below
    // once the lot exists so the reviewer can act on a real record. Declining
    // removes it again (see declineInvoicePrefixException).
    needsPrefixApproval = prefixResult.needsApproval;
    approvalPrefixId = prefixResult.prefix.id;
    prefixString = prefixResult.prefix.prefix;
  }
  const invoiceList = rawInvoiceList.map((n) => buildCompositeInvoiceNo(prefixString, invoiceSeqOf(n)));
  const invoiceNo = invoiceList[0] ?? "";
  const reprintSource = await reusableReprintSourceForInvoices(supabase, profile.factory_id, invoiceList, saleId);
  if (!reprintSource.ok) return reprintSource;
  const netWt = netWeight(bags, kgPerBag, sampleKg);
  const thresholdResult = await appliedThresholdForLot(supabase, profile.factory_id, saleId, grade);
  if (!thresholdResult.ok) return thresholdResult;
  const threshold = thresholdResult.threshold;
  const { data: brokerInvoice, error: brokerInvoiceError } = await supabase
    .from("auction_sales")
    .select("target_sale_no, selling_mark_id, status")
    .eq("id", saleId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (brokerInvoiceError) return { ok: false, error: friendlyError(brokerInvoiceError) };
  if (!brokerInvoice) return { ok: false, error: "Dispatch Invoice not found." };
  if (profile.role !== "owner" && !["draft", "dispatched"].includes(brokerInvoice.status as string)) {
    return { ok: false, error: "Only the owner can edit this dispatch invoice after it is confirmed." };
  }
  const sellingMarkId = brokerInvoice.selling_mark_id as string | null;
  if (!sellingMarkId) return { ok: false, error: "Assign a selling mark to the Dispatch Invoice before adding lots." };
  const isBelowAppliedThreshold = threshold != null && threshold > 0 && netWt < threshold;
  const { data: createdLot, error } = await supabase.from("auction_lots").insert({
    factory_id: profile.factory_id, sale_id: saleId, mark_id: sellingMarkId,
    invoice_no: invoiceNo, lot_no: formatFourDigitNo(str(formData.get("lot_no"))) || null,
    provisional_sale_no: (brokerInvoice.target_sale_no as string | null) ?? null,
    grade,
    bags,
    kg_per_bag: kgPerBag,
    sample_allowance: sampleKg,
    net_wt: netWt,
    ...estateInvoiceFields(formData),
    state: "invoiced",
    shutout: isBelowAppliedThreshold,
    reprint: Boolean(reprintSource.sourceLotId),
    shutout_reason: isBelowAppliedThreshold ? `Below broker minimum ${threshold.toFixed(2)} kg for ${grade}` : null,
    lot_source: "factory",
    reprint_source_lot_id: reprintSource.sourceLotId,
  }).select(`id, invoice_no, provisional_sale_no, final_sale_no, lot_no, grade, bags, kg_per_bag, sample_allowance, net_wt, ${ESTATE_INVOICE_SELECT}, state, shutout, shutout_reason, lot_source`).single();
  if (error || !createdLot) return { ok: false, error: friendlyError(error ?? { message: "Could not create the lot." }) };
  const { error: invoiceInsertError } = await supabase.from("lot_invoices").insert(invoiceList.map((invoice) => ({
    factory_id: profile.factory_id,
    lot_id: createdLot.id,
    invoice_no: invoice,
  })));
  if (invoiceInsertError) {
    const rollback = await deleteTenantRow(supabase, "auction_lots", createdLot.id as string);
    if (rollback.error) {
      return {
        ok: false,
        error: "The lot invoices could not be saved, and the temporary lot could not be cleaned up. Refresh and review the lot list before retrying.",
      };
    }
    return { ok: false, error: friendlyError(invoiceInsertError) };
  }
  // Raised only now: the reviewer decides about a record that already exists
  // and is on screen, and `created_record_id` is what lets a decline delete
  // exactly this lot rather than replaying a creation.
  let notice = "Lot added.";
  if (needsPrefixApproval && approvalPrefixId) {
    const { error: exceptionError } = await supabase.from("invoice_prefix_exceptions").insert({
      factory_id: profile.factory_id,
      category: "regular_invoice",
      requested_prefix_id: approvalPrefixId,
      context_id: saleId,
      payload: { invoice_no: invoiceList },
      requested_by: profile.id,
      created_record_id: createdLot.id as string,
    });
    if (exceptionError) return { ok: false, error: friendlyError(exceptionError) };
    notice = "Lot added, and sent for approval — this prefix isn't the active one.";
  }

  const synced = await syncDispatchStatusFromLots(supabase, saleId, profile.factory_id);
  if (!synced.ok) return synced;
  return {
    ok: true,
    notice,
    row: {
      id: createdLot.id as string,
      invoice_no: formatFourDigitNo(createdLot.invoice_no as string | null) || null,
      provisional_sale_no: formatFourDigitNo(createdLot.provisional_sale_no as string | null) || null,
      final_sale_no: formatFourDigitNo(createdLot.final_sale_no as string | null) || null,
      lot_no: formatFourDigitNo(createdLot.lot_no as string | null) || null,
      grade: createdLot.grade as string | null,
      bags: createdLot.bags as number | null,
      kg_per_bag: createdLot.kg_per_bag as number | null,
      sample_allowance: createdLot.sample_allowance as string | number | null,
      net_wt: createdLot.net_wt as string | number | null,
      mf_date: createdLot.mf_date as string | null,
      bag_type: createdLot.bag_type as string | null,
      chest_type: createdLot.chest_type as string | null,
      chest_numbers: createdLot.chest_numbers as string | null,
      moisture_level: createdLot.moisture_level as string | number | null,
      state: createdLot.state as string | null,
      shutout: Boolean(createdLot.shutout),
      shutout_reason: createdLot.shutout_reason as string | null,
      unsold: false,
      reprint: Boolean(reprintSource.sourceLotId),
      withdrawn: false,
      not_valued: false,
      missing: false,
      settled: false,
      lot_source: createdLot.lot_source as string | null,
      reprint_target_sale_id: null,
      reprint_target_label: null,
      threshold_min_net_kg: threshold,
      threshold_applies: threshold != null,
      marks: null,
      lot_invoices: invoiceList.map((invoice) => ({ invoice_no: invoice })),
    },
  };
}

/**
 * Removes a dispatch invoice that was opened for a lot entry which then failed,
 * so a rejected entry leaves nothing behind. Returns false if it could not be
 * removed, so the caller can say so rather than silently orphaning it.
 *
 * Re-checks emptiness against the database instead of trusting the caller:
 * auction_sales cascades to auction_lots, so deleting one that concurrently
 * gained a lot would destroy real work. An invoice that is no longer empty is
 * left alone and reported as success — it is no longer an orphan.
 */
async function discardEmptyBrokerInvoice(saleId: string): Promise<boolean> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-invoice-overview", "auction-dispatch-detail"]);
  const { count, error: countError } = await supabase
    .from("auction_lots")
    .select("id", { count: "exact", head: true })
    .eq("sale_id", saleId)
    .eq("factory_id", profile.factory_id);
  if (countError) return false;
  if ((count ?? 0) > 0) return true;
  const { error } = await deleteTenantRow(supabase, "auction_sales", saleId);
  return !error;
}

/**
 * Invoice Overview create: adds a lot invoice straight from the overview,
 * attaching it to the dispatch invoice for its broker + selling mark + dispatch
 * date and opening that dispatch invoice first if none is open yet. Both steps
 * are the existing ones — this only sequences them, so the overview cannot
 * drift from what the dispatch invoice pages do.
 *
 * It returns no row: the overview's row shape is a join of lot and broker
 * invoice fields, so the list refetches through `invalidate` rather than
 * splicing in a locally-built row that could disagree with the server.
 */
export async function createInvoiceFromOverview(formData: FormData): Promise<ListMutationResult> {
  const resolved = await resolveBrokerInvoiceForLot(formData);
  if (!resolved.ok) return { ok: false, error: resolved.error };
  if ("pending" in resolved) {
    return { ok: true, notice: "Sent for supervisor approval — this prefix isn't the active one." };
  }

  const created = await createDispatchedLotForList(resolved.saleId, formData);
  if (!created.ok) {
    // A lot cannot be validated before its parent exists — it is created with
    // the parent's id — so the dispatch invoice is already open by the time the
    // lot is rejected (below-minimum kg/bag, unknown grade, duplicate invoice
    // number...). Undo it, or every failed attempt leaves an empty draft
    // behind. Only when THIS call opened it, and only while it is still empty.
    if (resolved.created) {
      const discarded = await discardEmptyBrokerInvoice(resolved.saleId);
      if (!discarded) {
        return {
          ok: false,
          error: `${created.error} An empty dispatch invoice was left open — remove it from the dispatch invoice list.`,
        };
      }
    }
    return { ok: false, error: created.error };
  }
  const notice = "pending" in created
    ? created.notice
    : resolved.created
      ? "Invoice created, and a new dispatch invoice was opened for it."
      : created.notice;
  return { ok: true, notice, invalidate: OVERVIEW_INVALIDATION(resolved.saleId) };
}

const OVERVIEW_INVALIDATION = (saleId: string): NonNullable<Extract<ListMutationResult, { ok: true }>["invalidate"]> => [
  { kind: "all", key: "auction.invoice-overview" },
  { kind: "all", key: "auction.dispatches" },
  { kind: "exact", resource: { key: "auction.dispatch-lots", params: { saleId } } },
];

/**
 * Moves lots off one dispatch invoice onto another.
 *
 * The move is what turns a placeholder (IMB) invoice into real ones: tea is
 * dispatched before the broker is decided, so it is filed under IMB and split
 * across the real houses' invoices once they are known. A lot's parent invoice
 * is `sale_id` and nothing else, so the move is that one column — its lot
 * invoices, valuations and sale lines follow it by their own lot_id.
 *
 * The emptied source is deleted only when it was a placeholder: a real broker
 * invoice with no lots is still a record of a dispatch that happened.
 */
export async function moveLotsToBroker(
  lotIds: readonly string[],
  brokerId: string,
): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-bundled-dispatch-details"]);
  if (lotIds.length === 0) return { ok: false, error: "Select at least one lot invoice to move." };
  if (!brokerId) return { ok: false, error: "Pick the broker these lots go to." };
  if (!isRecordId(brokerId)) return { ok: false, error: notAnExisting(brokerId, "broker") };

  const { data: broker, error: brokerError } = await supabase
    .from("brokers").select("id, name").eq("id", brokerId).eq("factory_id", profile.factory_id).maybeSingle();
  if (brokerError) return { ok: false, error: friendlyError(brokerError) };
  if (!broker) return { ok: false, error: notAnExisting(brokerId, "broker") };

  const { data: lots, error: lotsError } = await supabase
    .from("auction_lots")
    .select("id, sale_id, invoice_no, auction_sales(id, broker_id, selling_mark_id, dispatch_date, sale_date, target_sale_no, sale_no)")
    .in("id", [...lotIds])
    .eq("factory_id", profile.factory_id);
  if (lotsError) return { ok: false, error: friendlyError(lotsError) };
  const lotRows = (lots ?? []) as unknown as {
    id: string;
    sale_id: string;
    invoice_no: string | null;
    auction_sales: { id: string; broker_id: string; selling_mark_id: string | null; dispatch_date: string | null; sale_date: string | null; target_sale_no: string | null; sale_no: string | null } | null;
  }[];
  if (lotRows.length === 0) return { ok: false, error: "Those lot invoices could not be found." };

  // A selection made on a physical dispatch can span several dispatch invoices,
  // so the move runs per source invoice: each one resolves its own target (the
  // picked broker's open invoice for that mark and dispatch date, created if
  // there is none), which is the same grouping rule every other entry path uses.
  const bySource = new Map<string, typeof lotRows>();
  for (const lot of lotRows) {
    bySource.set(lot.sale_id, [...(bySource.get(lot.sale_id) ?? []), lot]);
  }

  const targets = new Set<string>();
  let moved = 0;
  let deletedPlaceholders = 0;
  for (const [sourceSaleId, sourceLots] of bySource) {
    const source = sourceLots[0]!.auction_sales;
    if (!source) return { ok: false, error: "A lot invoice has no dispatch invoice to move it off." };
    if (source.broker_id === brokerId) continue;

    const editError = await dispatchEditError(supabase, sourceSaleId, profile.factory_id, profile.role);
    if (editError) return { ok: false, error: editError };

    const form = new FormData();
    form.set("broker_id", brokerId);
    form.set("selling_mark_id", source.selling_mark_id ?? "");
    form.set("dispatch_date", source.dispatch_date ?? "");
    form.set("target_sale_no", source.target_sale_no ?? source.sale_no ?? "");
    form.set("sale_date", source.sale_date ?? "");
    const resolved = await resolveBrokerInvoiceForLot(form);
    if (!resolved.ok) return { ok: false, error: resolved.error };
    if ("pending" in resolved) {
      return { ok: false, error: "That broker has no open invoice, and opening one needs supervisor approval for this prefix." };
    }

    const { error: moveError } = await supabase
      .from("auction_lots")
      .update({ sale_id: resolved.saleId })
      .in("id", sourceLots.map((lot) => lot.id))
      .eq("sale_id", sourceSaleId)
      .eq("factory_id", profile.factory_id);
    // (sale_id, invoice_no) is unique: the target already holds that lot invoice.
    if (moveError?.code === "23505") {
      return { ok: false, error: `${broker.name} already has a lot invoice with one of these numbers. Move them one at a time, or renumber first.` };
    }
    if (moveError) return { ok: false, error: friendlyError(moveError) };
    moved += sourceLots.length;
    targets.add(resolved.saleId);

    const emptied = await deletePlaceholderInvoiceIfEmpty(supabase, sourceSaleId, profile.factory_id);
    if (!emptied.ok) return emptied;
    if (emptied.deleted) deletedPlaceholders += 1;
    else {
      const synced = await syncDispatchStatusFromLots(supabase, sourceSaleId, profile.factory_id);
      if (!synced.ok) return synced;
    }
  }

  if (moved === 0) return { ok: false, error: `Those lot invoices are already with ${broker.name}.` };

  for (const targetSaleId of targets) {
    const synced = await syncDispatchStatusFromLots(supabase, targetSaleId, profile.factory_id);
    if (!synced.ok) return synced;
    // The physical dispatch bundling these invoices derives its own status
    // from theirs, and both ends just moved.
    await syncDispatchForBrokerInvoice(supabase, targetSaleId, profile.factory_id);
  }

  revalidatePath(AUC);
  return {
    ok: true,
    notice: `${moved} lot invoice${moved === 1 ? "" : "s"} moved to ${broker.name}.${deletedPlaceholders > 0 ? ` ${deletedPlaceholders} empty placeholder invoice${deletedPlaceholders === 1 ? " was" : "s were"} deleted.` : ""}`,
    invalidate: [
      { kind: "all", key: "auction.invoice-overview" },
      { kind: "all", key: "auction.dispatches" },
      ...[...bySource.keys(), ...targets].map((saleId) => (
        { kind: "exact", resource: { key: "auction.dispatch-lots", params: { saleId } } } as const
      )),
    ],
  };
}

/**
 * Drops a placeholder (IMB) dispatch invoice once its last lot has left. Any
 * other invoice is kept: it records a dispatch that really happened.
 */
async function deletePlaceholderInvoiceIfEmpty(
  supabase: Supa,
  saleId: string,
  factoryId: string,
): Promise<{ ok: true; deleted: boolean } | { ok: false; error: string }> {
  const [{ count, error: countError }, { data: sale, error: saleError }] = await Promise.all([
    supabase
      .from("auction_lots")
      .select("id", { count: "exact", head: true })
      .eq("sale_id", saleId)
      .eq("factory_id", factoryId),
    supabase
      .from("auction_sales")
      .select("id, brokers(name)")
      .eq("id", saleId)
      .eq("factory_id", factoryId)
      .maybeSingle(),
  ]);
  if (countError || saleError) return { ok: false, error: friendlyError(countError ?? saleError) };
  const isPlaceholder = isPlaceholderBrokerName((sale?.brokers as unknown as { name: string } | null)?.name);
  if ((count ?? 0) > 0 || !isPlaceholder) return { ok: true, deleted: false };
  const { error: deleteError } = await deleteTenantRow(supabase, "auction_sales", saleId);
  if (deleteError) return { ok: false, error: deleteError };
  return { ok: true, deleted: true };
}

/** Replays a lot creation from an approved invoice_prefix_exceptions row. */
export async function createLotFromApprovedException(
  saleId: string,
  payload: Record<string, unknown>,
  requestedPrefixId: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const formData = new FormData();
  const invoiceNos = Array.isArray(payload.invoice_no) ? (payload.invoice_no as unknown[]).map(String) : [String(payload.invoice_no ?? "")];
  for (const value of invoiceNos) formData.append("invoice_no", value);
  if (payload.lot_no != null) formData.set("lot_no", String(payload.lot_no));
  if (payload.grade != null) formData.set("grade", String(payload.grade));
  if (payload.bags != null) formData.set("bags", String(payload.bags));
  if (payload.kg_per_bag != null) formData.set("kg_per_bag", String(payload.kg_per_bag));
  if (payload.sample_allowance != null) formData.set("sample_allowance", String(payload.sample_allowance));
  const result = await createDispatchedLotForList(saleId, formData, { bypassPrefixId: requestedPrefixId });
  if (!result.ok) return result;
  if ("pending" in result) return { ok: false, error: "Unexpected pending state while replaying an approved lot." };
  return { ok: true, id: result.row.id };
}

// Only invoiced/pending lots can be removed by hand (to fix entry mistakes).
// Lots on a draft dispatch invoice can be removed by any auction role, but only while
// still invoiced/pending (fixing entry mistakes). Once the dispatch invoice is
// confirmed, the delete command is OWNER-ONLY. PostgreSQL cascades only wholly
// owned operational rows (invoice aliases and valuation); financial sale/VAT
// history remains restrictive and returns a dependent-record error.
export async function deleteLot(id: string, saleId: string): Promise<ListMutationResult> {
  const { supabase, profile } = await requireModuleAccess("auction", ["auction-dispatch-detail", "auction-invoice-overview", "auction-bundled-dispatch-details", "auction-sale-detail"]);
  const { data: lot, error: lotError } = await supabase
    .from("auction_lots")
    .select("id, state, auction_sales(status)")
    .eq("id", id)
    .eq("sale_id", saleId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (lotError) return { ok: false, error: friendlyError(lotError) };
  if (!lot) return { ok: false, error: "Lot not found." };
  const saleStatus = (lot.auction_sales as unknown as { status: string } | null)?.status;
  const isDraft = saleStatus === "draft" || saleStatus === "dispatched";
  const isOwner = profile.role === "owner";
  if (!isDraft && !isOwner) {
    return { ok: false, error: "Only the owner can delete lots after the dispatch invoice is confirmed." };
  }
  if (!isOwner && lot.state !== "invoiced") {
    return { ok: false, error: "Only invoiced lots can be removed." };
  }
  const { error: deleteError } = await deleteTenantRow(supabase, "auction_lots", id);
  if (deleteError) return { ok: false, error: deleteError };
  const synced = await syncDispatchStatusFromLots(supabase, saleId, profile.factory_id);
  if (!synced.ok) return synced;
  return { ok: true, notice: "Lot deleted.", invalidate: OVERVIEW_INVALIDATION(saleId) };
}
