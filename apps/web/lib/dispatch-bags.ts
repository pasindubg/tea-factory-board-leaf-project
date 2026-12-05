/** Shared weighing rules. This module has no persistence or device dependencies. */
export type BagWeightPolicy = {
  targetGrams: number;
  underToleranceGrams: number;
  overToleranceGrams: number;
};

export type ScaleReading = {
  id: string;
  deviceId: string;
  /** Stable for a physical load; changes only after removal/return to zero. */
  loadId: string;
  source: "simulator" | "scale";
  netGrams: number;
  stable: boolean;
  receivedAtMs: number;
};

/** Hardware adapters must normalize units/tare and report disconnects as null. */
export interface BagScaleAdapter {
  connect(onReading: (reading: ScaleReading | null) => void): Promise<void>;
  disconnect(): Promise<void>;
}

export type DispatchBag = {
  lotId: string;
  bagNumber: number;
  confirmation: null | {
    reading: ScaleReading;
    policy: BagWeightPolicy;
    confirmedAtMs: number;
  };
};

export const READING_MAX_AGE_MS = 5_000;
const whole = (value: number) => Number.isSafeInteger(value) && value >= 0;

/** Reject sub-gram input instead of silently rounding a tolerance boundary. */
export function kgToGrams(value: string | number): number | null {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) return null;
  const [kg, fraction = ""] = text.split(".");
  const grams = Number(kg) * 1_000 + Number(fraction.padEnd(3, "0"));
  return whole(grams) ? grams : null;
}

export function validWeightPolicy(policy: BagWeightPolicy): boolean {
  return whole(policy.targetGrams) && policy.targetGrams > 0
    && whole(policy.underToleranceGrams) && policy.underToleranceGrams < policy.targetGrams
    && whole(policy.overToleranceGrams)
    && Number.isSafeInteger(policy.targetGrams + policy.overToleranceGrams);
}

export type WeightAssessment = {
  status: "ready" | "underweight" | "overweight" | "blocked";
  message: string;
};

export function assessBagWeight(
  policy: BagWeightPolicy,
  reading: ScaleReading | null,
  nowMs: number,
): WeightAssessment {
  if (!validWeightPolicy(policy)) return { status: "blocked", message: "Set a positive target and valid whole-gram tolerances." };
  if (!reading) return { status: "blocked", message: "Place a bag on the scale and capture a reading." };
  if (!reading.id || !reading.deviceId || !reading.loadId || !whole(reading.netGrams) || reading.netGrams === 0
    || !Number.isFinite(nowMs) || !Number.isFinite(reading.receivedAtMs)) {
    return { status: "blocked", message: "The scale reading is invalid." };
  }
  const age = nowMs - reading.receivedAtMs;
  if (age < 0 || age > READING_MAX_AGE_MS) return { status: "blocked", message: "Reading expired. Capture a fresh reading." };
  if (!reading.stable) return { status: "blocked", message: "Wait for the scale to settle." };
  if (reading.netGrams < policy.targetGrams - policy.underToleranceGrams) {
    return { status: "underweight", message: `Underweight by ${policy.targetGrams - reading.netGrams} g. Adjust the bag before dispatch.` };
  }
  if (reading.netGrams > policy.targetGrams + policy.overToleranceGrams) {
    return { status: "overweight", message: `Overweight by ${reading.netGrams - policy.targetGrams} g. Adjust the bag before dispatch.` };
  }
  return { status: "ready", message: "Within tolerance. Select a pending bag to confirm." };
}

export function createPendingBags(lotId: string, count: number): DispatchBag[] {
  if (!lotId || !Number.isSafeInteger(count) || count <= 0) throw new Error("A lot needs a positive whole bag count.");
  return Array.from({ length: count }, (_, index) => ({ lotId, bagNumber: index + 1, confirmation: null }));
}

export function confirmDispatchBag(
  bags: readonly DispatchBag[],
  bagNumber: number,
  policy: BagWeightPolicy,
  reading: ScaleReading | null,
  nowMs: number,
): { ok: true; bags: DispatchBag[] } | { ok: false; error: string } {
  const bag = bags.find((item) => item.bagNumber === bagNumber);
  if (!bag) return { ok: false, error: "Bag not found." };
  if (bag.confirmation) return { ok: false, error: "This bag is already dispatched." };
  const assessment = assessBagWeight(policy, reading, nowMs);
  if (assessment.status !== "ready" || !reading) return { ok: false, error: assessment.message };
  if (bags.some((item) => item.confirmation?.reading.deviceId === reading.deviceId
    && item.confirmation.reading.loadId === reading.loadId)) {
    return { ok: false, error: "Remove the previous bag before weighing another." };
  }
  const previousPolicy = bags.find((item) => item.confirmation)?.confirmation?.policy;
  if (previousPolicy && (previousPolicy.targetGrams !== policy.targetGrams
    || previousPolicy.underToleranceGrams !== policy.underToleranceGrams
    || previousPolicy.overToleranceGrams !== policy.overToleranceGrams)) {
    return { ok: false, error: "The weighing policy is locked after the first bag." };
  }
  return {
    ok: true,
    bags: bags.map((item) => item === bag ? {
      ...item,
      confirmation: { reading: { ...reading }, policy: { ...policy }, confirmedAtMs: nowMs },
    } : item),
  };
}

export type LotBagProgress = { lotId: string; expectedBags: number; bags: readonly DispatchBag[] };

export function isLotBagDispatchComplete(lot: LotBagProgress): boolean {
  return lot.expectedBags > 0 && Number.isSafeInteger(lot.expectedBags)
    && lot.bags.length === lot.expectedBags
    && new Set(lot.bags.map((bag) => bag.bagNumber)).size === lot.expectedBags
    && lot.bags.every((bag) => bag.lotId === lot.lotId && Number.isInteger(bag.bagNumber)
      && bag.bagNumber >= 1 && bag.bagNumber <= lot.expectedBags && bag.confirmation !== null);
}

/** Supply the complete physical manifest, never a filtered or auction-history list. */
export function isDispatchBagCheckComplete(lots: readonly LotBagProgress[]): boolean {
  return lots.length > 0 && new Set(lots.map((lot) => lot.lotId)).size === lots.length
    && lots.every(isLotBagDispatchComplete);
}
