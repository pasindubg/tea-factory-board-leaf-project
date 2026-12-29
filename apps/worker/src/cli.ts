import { readFileSync } from "node:fs";
import { register, replayMapping } from "./contracts.js";
import { normalize, processSamples, replay } from "./observations.js";
import { runDue } from "./engine.js";
import { openStore } from "./store.js";

async function main() {
  const args = process.argv.slice(2).join(" ");
  if (args === "run-due --once --dry-run") {
    const { mapping } = register(JSON.parse(readFileSync(new URL("../fixtures/plan.json", import.meta.url), "utf8")), replayMapping);
    const slot = Date.parse("2026-01-01T12:30:00Z");
    const stages = ["stove", "trough"] as const;
    const samples = normalize(replay(slot, mapping, [...stages]), mapping, [...stages], slot);
    const sizes = stages.map(stage => processSamples(stage, samples.filter(s => s.kind === stage)).length);
    console.log(JSON.stringify({ synthetic: true, dryRun: true, stove: sizes[0], trough: sizes[1] }));
    return;
  }
  if (args !== "run-due --once" && args !== "health") throw new Error();
  if (process.env.WORKER_ENABLED !== "true") {
    console.log(JSON.stringify({ enabled: false }));
    return;
  }
  const urls: unknown = JSON.parse(process.env.WORKER_REPLAY_URLS ?? "null");
  if (!Array.isArray(urls) || urls.length < 1 || urls.length > 4 || urls.some(url => typeof url !== "string")) throw new Error();
  const stop = new AbortController();
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => stop.abort());
  const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(90_000)]);
  const stores = urls.map(openStore);
  try {
    if (args === "health") {
      console.log(JSON.stringify({ synthetic: true, health: await Promise.all(stores.map(s => s.health())) }));
      return;
    }
    const totals = await runDue(stores, signal);
    console.log(JSON.stringify({ synthetic: true, ...totals, interrupted: signal.aborted }));
    if (totals.failed || signal.aborted) process.exitCode = 1;
  } finally {
    await Promise.all(stores.map(s => s.close()));
  }
}
main().catch(() => {
  console.error("Worker stopped. Check the command, replay configuration and service access.");
  process.exitCode = 1;
});
