import { z } from "zod";
import { unit, type Consumer, type Mapping } from "./contracts.js";

const common = {
  sensor: z.string().regex(/^[a-z][a-z0-9-]{0,47}$/),
  time: z.iso.datetime({ offset: true }), unit,
};
const reading = z.number().finite().nullable();
const row = z.discriminatedUnion("kind", [
  z.strictObject({ ...common, kind: z.literal("stove"), temperature: reading }),
  z.strictObject({ ...common, kind: z.literal("trough"), dry: reading, wet: reading }),
]);
const batch = z.array(row).max(512);
type Row = z.infer<typeof row>;
const qualities = ["ok", "missing", "invalid", "reversed", "future", "conflict"] as const;
type Quality = typeof qualities[number];
export type Sample = Row & { utc: string; quality: Quality; collected: string };

function quality(r: Row, now: number): Quality {
  if (Date.parse(r.time) > now) return "future";
  const values = r.kind === "stove" ? [r.temperature] : [r.dry, r.wet];
  if (values.includes(null)) return "missing";
  if (values.some(n => n !== null && (n < -459.67 || n > 1000 || (r.unit === "C" && n < -273.15)))) return "invalid";
  if (r.kind === "trough" && r.dry! < r.wet!) return "reversed";
  return "ok";
}

export function shiftDate(utc: string) {
  // Colombo is UTC+05:30. The operating day begins at 18:00 local.
  return new Date(Date.parse(utc) - 12.5 * 3600_000).toISOString().slice(0, 10);
}

export function normalize(input: unknown, mapping: Mapping, enabled: Consumer[], now: number) {
  const samples = new Map<string, Sample>();
  for (const r of batch.parse(input)) {
    if (!enabled.includes(r.kind) || (r.kind === "stove"
      ? r.sensor !== mapping.dryer.sensor : !mapping.bulbs.sensors.includes(r.sensor))) continue;
    if (r.unit !== mapping.unit) throw new Error("Incompatible unit");
    const utc = new Date(r.time).toISOString();
    const key = [r.kind, r.sensor, utc].join("/");
    const previous = samples.get(key);
    if (previous) {
      const equal = previous.kind === "stove"
        ? r.kind === "stove" && previous.temperature === r.temperature
        : r.kind === "trough" && previous.dry === r.dry && previous.wet === r.wet;
      if (!equal) previous.quality = "conflict";
    } else {
      samples.set(key, { ...r, utc, quality: quality(r, now), collected: new Date(now).toISOString() });
    }
  }
  return [...samples.values()].sort((a, b) => a.utc.localeCompare(b.utc));
}

export function processSamples(kind: Consumer, samples: Sample[]) {
  return samples.map(s => {
    if (s.kind !== kind) throw new Error("Wrong consumer");
    const base = { ...s, shift: shiftDate(s.utc) };
    if (s.kind === "stove") return { ...base, guidance: null, reason: "observe-only" };
    return { ...base, difference: s.dry !== null && s.wet !== null && ["ok", "reversed"].includes(s.quality)
      ? Number((s.dry - s.wet).toFixed(4)) : null };
  });
}

// Synthetic only. No HTTP transport, vendor address, alert or dose capability.
export function replay(slot: number, mapping: Mapping, enabled: Consumer[]): Row[] {
  const time = new Date(slot).toISOString();
  const rows: Row[] = [];
  if (enabled.includes("stove")) {
    rows.push({ kind: "stove", sensor: mapping.dryer.sensor, time, unit: mapping.unit, temperature: 55 });
  }
  if (enabled.includes("trough")) {
    for (const sensor of mapping.bulbs.sensors) {
      rows.push({ kind: "trough", sensor, time, unit: mapping.unit, dry: 31, wet: 27 });
    }
  }
  return rows;
}
