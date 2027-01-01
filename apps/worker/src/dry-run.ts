import { readFileSync } from "node:fs";
import { register, replayMapping } from "./contracts.js";
import { normalize, processSamples, replay } from "./observations.js";

export function runDryRun() {
  const plan = JSON.parse(readFileSync(new URL("../fixtures/plan.json", import.meta.url), "utf8"));
  const { mapping } = register(plan, replayMapping);
  const slot = Date.parse("2026-01-01T12:30:00Z");
  const stages = ["stove", "trough"] as const;
  const samples = normalize(replay(slot, mapping, [...stages]), mapping, [...stages], slot);
  const [stove, trough] = stages.map(stage =>
    processSamples(stage, samples.filter(sample => sample.kind === stage)).length
  );
  return { synthetic: true, dryRun: true, stove, trough };
}
