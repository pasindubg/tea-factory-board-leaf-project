"use server";

import { friendlyError } from "@/lib/errors";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import { parseUuidListParams } from "@/lib/framework/lists/list-resource-validation";
import { requirePagePermission } from "@/lib/profile";
import { assessBagWeight, type BagWeightPolicy, type ScaleReading } from "@/lib/modules/auction/dispatches/dispatch-bags";

const isUuid = (value: string) => parseUuidListParams({ id: value }, "id").ok;
const validGrams = (value: number) => Number.isInteger(value) && value >= 0 && value <= 2_147_483_647;
const invalid = (error: string): ListMutationResult => ({ ok: false, error });

export async function enableDispatchBagChecks(dispatchId: string): Promise<ListMutationResult> {
  const { supabase } = await requirePagePermission("auction-dispatch-lot-detail", "update");
  if (!isUuid(dispatchId)) return invalid("Invalid physical dispatch.");
  const { error } = await supabase.rpc("enable_dispatch_bag_checks", { p_dispatch_id: dispatchId });
  if (error) return invalid(friendlyError(error));
  return { ok: true, notice: "Bag verification enabled for this dispatch.", invalidate: [
    { kind: "all", key: "auction.dispatch-progress" },
    { kind: "all", key: "auction.physical-dispatches" },
  ] };
}

export async function startDispatchBagChecks(
  dispatchId: string,
  underToleranceGrams: number,
  overToleranceGrams: number,
): Promise<ListMutationResult> {
  const { supabase } = await requirePagePermission("auction-dispatch-lot-detail", "update");
  if (!isUuid(dispatchId) || !validGrams(underToleranceGrams) || !validGrams(overToleranceGrams)) {
    return invalid("Choose valid whole-gram tolerances for this dispatch.");
  }
  const { data, error } = await supabase.rpc("start_dispatch_bag_checks", {
    p_dispatch_id: dispatchId,
    p_under_grams: underToleranceGrams,
    p_over_grams: overToleranceGrams,
  });
  if (error) return invalid(friendlyError(error));
  return {
    ok: true,
    notice: `Bag checks started for ${Number(data)} physical lot${Number(data) === 1 ? "" : "s"}.`,
    invalidate: [
      { kind: "all", key: "auction.dispatch-bags" },
      { kind: "all", key: "auction.dispatch-progress" },
      { kind: "all", key: "auction.physical-dispatches" },
    ],
  };
}

export async function confirmDispatchBagFromScale(
  dispatchId: string,
  lotId: string,
  bagNumber: number,
  reading: ScaleReading,
  requestId: string,
): Promise<ListMutationResult> {
  const { supabase } = await requirePagePermission("auction-dispatch-lot-detail", "update");
  if (!isUuid(dispatchId) || !isUuid(lotId) || !isUuid(requestId) || !Number.isSafeInteger(bagNumber) || bagNumber <= 0
    || reading.source !== "scale" || !isUuid(reading.id) || !isUuid(reading.loadId)
    || !reading.deviceId || reading.deviceId.length > 200) {
    return invalid("A connected scale reading is required to dispatch this bag.");
  }
  // The database uses the frozen manifest policy. This local check only avoids
  // opening a request for a stale or obviously invalid frame.
  const permissivePolicy: BagWeightPolicy = { targetGrams: reading.netGrams, underToleranceGrams: 0, overToleranceGrams: 0 };
  if (!validGrams(reading.netGrams) || assessBagWeight(permissivePolicy, reading, Date.now()).status !== "ready") {
    return invalid("Wait for a fresh, stable scale reading and try again.");
  }
  const { data, error } = await supabase.rpc("confirm_dispatch_bag", {
    p_dispatch_id: dispatchId,
    p_lot_id: lotId,
    p_bag_number: bagNumber,
    p_measured_grams: reading.netGrams,
    p_device_id: reading.deviceId,
    p_load_id: reading.loadId,
    p_reading_id: reading.id,
    p_request_id: requestId,
    p_source: "scale",
    p_stable: reading.stable,
    p_received_at: new Date(reading.receivedAtMs).toISOString(),
  });
  if (error) return invalid(friendlyError(error));
  const result = data as { lotComplete?: boolean; dispatchComplete?: boolean } | null;
  return {
    ok: true,
    notice: result?.dispatchComplete ? `Bag ${bagNumber} confirmed. All lots in this dispatch are dispatched.`
      : result?.lotComplete ? `Bag ${bagNumber} confirmed. This lot is dispatched.`
        : `Bag ${bagNumber} confirmed.`,
    invalidate: [
      { kind: "all", key: "auction.dispatch-bags" },
      { kind: "all", key: "auction.dispatch-progress" },
      { kind: "all", key: "auction.physical-dispatches" },
      { kind: "all", key: "auction.invoice-overview" },
    ],
  };
}
