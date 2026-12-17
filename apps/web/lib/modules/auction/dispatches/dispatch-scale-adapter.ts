import type { BagScaleAdapter } from "@/lib/modules/auction/dispatches/dispatch-bags";

/**
 * The scale protocol is installation-specific. Keep the production port closed
 * until a model, transport, frame samples, stability flag and tare basis are
 * verified. A simulator must never be returned from this factory.
 */
export function createDispatchScaleAdapter(): BagScaleAdapter | null {
  return null;
}
