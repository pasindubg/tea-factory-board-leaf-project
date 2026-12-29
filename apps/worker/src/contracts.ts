import { z } from "zod";

const ref = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/);
const source = z.strictObject({
  version: z.literal(1), kind: z.literal("source"), key: ref,
  connector: z.literal("gltea.readObservations"), connectionRef: ref,
  intervalSeconds: z.number().int().min(300).max(3600).multipleOf(300),
});
const workflow = z.strictObject({
  version: z.literal(1), kind: z.literal("workflow"), key: ref,
  on: z.strictObject({ source: ref, event: z.literal("observations.accepted") }),
});
// Exact tuples encode both the allowlist and each permitted predecessor.
const plan = z.strictObject({
  source,
  stove: workflow.extend({ steps: z.tuple([
    z.strictObject({ action: z.literal("dryer.select"), mappingRef: ref }),
    z.strictObject({ action: z.literal("withering.assess"), rulesRef: ref }),
    z.strictObject({ action: z.literal("stove.saveStatus") }),
  ]) }),
  trough: workflow.extend({ steps: z.tuple([
    z.strictObject({ action: z.literal("trough.mapSensors"), mappingRef: ref }),
    z.strictObject({ action: z.literal("trough.calculateDryMinusWet") }),
    z.strictObject({ action: z.literal("trough.saveSeries") }),
  ]) }),
});

export const unit = z.enum(["C", "F"]);
export const mappingSchema = z.strictObject({
  connectionRef: ref, unit,
  dryer: z.strictObject({ ref, sensor: ref }),
  bulbs: z.strictObject({ ref, sensors: z.array(ref).min(1).max(32) }),
  rules: z.strictObject({ ref, mode: z.literal("observe-only") }),
});
export type Mapping = z.infer<typeof mappingSchema>;
export type Consumer = "stove" | "trough";
export type Stage = "source" | Consumer;

export function register(input: unknown, storedMapping: unknown) {
  if (Buffer.byteLength(JSON.stringify(input)) > 8192) throw new Error("Oversize plan");
  const p = plan.parse(input);
  const m = mappingSchema.parse(storedMapping);
  if (new Set([p.source.key, p.stove.key, p.trough.key]).size !== 3 ||
      p.source.key !== p.stove.on.source || p.source.key !== p.trough.on.source ||
      p.source.connectionRef !== m.connectionRef ||
      p.stove.steps[0].mappingRef !== m.dryer.ref || p.stove.steps[1].rulesRef !== m.rules.ref ||
      p.trough.steps[0].mappingRef !== m.bulbs.ref ||
      new Set(m.bulbs.sensors).size !== m.bulbs.sensors.length) throw new Error("Unbound reference");
  return { plan: p, mapping: m };
}

export const replayMapping: Mapping = {
  connectionRef: "factory-gltea", unit: "C",
  dryer: { ref: "stove-sensor", sensor: "dryer-1" },
  bulbs: { ref: "trough-hygrometers", sensors: ["hygrometer-01", "hygrometer-02"] },
  rules: { ref: "approved-stove-rules", mode: "observe-only" },
};
