import type { Consumer, Mapping } from "./contracts.js";
import { normalize, processSamples, replay, type Sample } from "./observations.js";
import type { Store } from "./store.js";

export type Collector = (slot: number, mapping: Mapping, enabled: Consumer[], signal: AbortSignal) => Promise<unknown>;

// One authenticated connection per store. Round-robin claims, a fixed upper
// bound on retries/work, and no transaction open during the collection step.
export async function runDue(stores: Store[], signal: AbortSignal,
  collect: Collector = async (slot, mapping, enabled) => replay(slot, mapping, enabled),
  consume = processSamples) {
  const totals = { claimed: 0, fetched: 0, completed: 0, failed: 0, fenced: 0 };
  const active = new Set(stores);
  for (let round = 0; round < 6 && active.size; round++) {
    for (const store of active) {
      if (signal.aborted) return totals;
      try {
        const c = await store.claim();
        if (!c) { active.delete(store); continue; }
        totals.claimed++;
        let result: Sample[] | null = null;
        try {
          // Invalid stored data follows the same bounded retry path as a
          // failed consumer. A revoked lease still exits without a write.
          const input = await store.access(c);
          if (!input) { totals.fenced++; continue; }
          if (signal.aborted) return totals;
          if (c.stage === "source") {
            const timeout = AbortSignal.any([signal, AbortSignal.timeout(8000)]);
            const rows = await Promise.race([
              collect(c.slot, input.mapping, input.enabled, timeout),
              new Promise<never>((_, reject) => timeout.addEventListener("abort", () => reject(new Error("Stopped")), { once: true })),
            ]);
            totals.fetched++;
            result = normalize(rows, input.mapping, input.enabled, Date.now());
          } else {
            result = consume(c.stage, input.samples);
          }
        } catch {
          // Only persist a bounded retry. Never log vendor payloads or secrets.
          totals.failed++;
        }
        if (signal.aborted) return totals;
        if (!await store.finish(c, result)) totals.fenced++;
        else if (result) totals.completed++;
      } catch {
        // A lost connection or uncertain commit is recovered by lease expiry.
        active.delete(store);
        totals.failed++;
      }
    }
  }
  return totals;
}
