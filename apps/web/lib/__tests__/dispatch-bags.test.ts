import { describe, expect, it } from "vitest";
import {
  assessBagWeight, confirmDispatchBag, createPendingBags, isDispatchBagCheckComplete,
  isLotBagDispatchComplete, kgToGrams, type BagWeightPolicy, type ScaleReading,
} from "@/lib/modules/auction/dispatches/dispatch-bags";
import { PAGE_DEFINITIONS } from "../roles";

const policy: BagWeightPolicy = { targetGrams: 32_000, underToleranceGrams: 100, overToleranceGrams: 150 };
const reading: ScaleReading = { id: "reading-1", deviceId: "scale-1", loadId: "load-1", source: "simulator", netGrams: 32_000, stable: true, receivedAtMs: 10_000 };

describe("dispatch bag weighing", () => {
  it.each([["32", 32_000], ["31.901", 31_901], ["0.001", 1], ["", null], ["32.0001", null], ["-1", null], ["Infinity", null], ["1e3", null]])("converts %s to integer grams", (input, expected) => {
    expect(kgToGrams(input)).toBe(expected);
  });

  it.each([[31_899, "underweight"], [31_900, "ready"], [32_000, "ready"], [32_150, "ready"], [32_151, "overweight"]])("checks inclusive asymmetric boundary %s", (grams, status) => {
    expect(assessBagWeight(policy, { ...reading, netGrams: grams }, 10_000).status).toBe(status);
  });

  it("accepts zero tolerance only at the exact target", () => {
    const exact = { ...policy, underToleranceGrams: 0, overToleranceGrams: 0 };
    expect(assessBagWeight(exact, reading, 10_000).status).toBe("ready");
    expect(assessBagWeight(exact, { ...reading, netGrams: 32_001 }, 10_000).status).toBe("overweight");
  });

  it.each([
    null, { ...reading, stable: false }, { ...reading, netGrams: NaN }, { ...reading, netGrams: 0 },
    { ...reading, netGrams: 1.5 }, { ...reading, receivedAtMs: 10_001 },
    { ...reading, receivedAtMs: 4_999 }, { ...reading, loadId: "" }, { ...reading, receivedAtMs: NaN },
  ])("blocks missing, unstable, stale, future or invalid readings", (value) => {
    expect(assessBagWeight(policy, value, 10_000).status).toBe("blocked");
  });

  it.each([
    { ...policy, underToleranceGrams: -1 }, { ...policy, overToleranceGrams: 0.5 },
    { ...policy, targetGrams: 0 }, { ...policy, underToleranceGrams: 32_000 },
    { ...policy, overToleranceGrams: NaN },
  ])("blocks an invalid weighing policy", (value) => {
    expect(assessBagWeight(value, reading, 10_000).status).toBe("blocked");
  });

  it("supports unusual bag counts and refuses missing/fractional counts", () => {
    expect(createPendingBags("lot", 17).map((bag) => bag.bagNumber)).toEqual(Array.from({ length: 17 }, (_, i) => i + 1));
    for (const count of [0, -1, 1.5, NaN]) expect(() => createPendingBags("lot", count)).toThrow();
  });

  it("revalidates at confirmation and does not mutate the input", () => {
    const bags = createPendingBags("lot", 2);
    expect(confirmDispatchBag(bags, 1, policy, reading, 15_001).ok).toBe(false);
    expect(confirmDispatchBag(bags, 3, policy, reading, 10_000).ok).toBe(false);
    const confirmed = confirmDispatchBag(bags, 1, policy, reading, 10_000);
    expect(confirmed.ok).toBe(true);
    expect(bags[0].confirmation).toBeNull();
    if (!confirmed.ok) throw new Error("Expected confirmation");
    expect(confirmDispatchBag(confirmed.bags, 1, policy, reading, 10_000).ok).toBe(false);
    expect(confirmDispatchBag(confirmed.bags, 2, policy, { ...reading, id: "new-frame" }, 10_000).ok).toBe(false);
    expect(confirmDispatchBag(confirmed.bags, 2, { ...policy, overToleranceGrams: 200 }, { ...reading, loadId: "load-2" }, 10_000).ok).toBe(false);
    expect(confirmDispatchBag(confirmed.bags, 2, policy, { ...reading, loadId: "load-2" }, 10_000).ok).toBe(true);
    expect(confirmed.bags[0].confirmation?.reading).not.toBe(reading);
    expect(confirmed.bags[0].confirmation?.policy).not.toBe(policy);
  });

  it("completes only the full, nonempty physical manifest", () => {
    const confirmed = confirmDispatchBag(createPendingBags("lot", 1), 1, policy, reading, 10_000);
    if (!confirmed.ok) throw new Error("Expected confirmation");
    const lot = { lotId: "lot", expectedBags: 1, bags: confirmed.bags };
    expect(isLotBagDispatchComplete(lot)).toBe(true);
    expect(isLotBagDispatchComplete({ ...lot, expectedBags: 2 })).toBe(false);
    expect(isLotBagDispatchComplete({ ...lot, lotId: "another-lot" })).toBe(false);
    expect(isLotBagDispatchComplete({ ...lot, expectedBags: 2, bags: [...lot.bags, ...lot.bags] })).toBe(false);
    expect(isDispatchBagCheckComplete([])).toBe(false);
    expect(isDispatchBagCheckComplete([lot])).toBe(true);
    expect(isDispatchBagCheckComplete([lot, lot])).toBe(false);
    expect(isDispatchBagCheckComplete([lot, { lotId: "other", expectedBags: 1, bags: createPendingBags("other", 1) }])).toBe(false);
  });

  it("registers lot details with the existing dispatch default roles", () => {
    const page = PAGE_DEFINITIONS.find((entry) => entry.key === "auction-dispatch-lot-detail")!;
    expect(page.group).toBe("Dispatch Handling");
    expect(page.roles).toEqual(PAGE_DEFINITIONS.find((entry) => entry.key === "auction-dispatch-detail-view")!.roles);
    expect(page.roles).not.toContain("collector");
    expect(page.roles).not.toContain("supplier");
  });
});
