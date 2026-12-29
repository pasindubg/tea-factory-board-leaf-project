import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register, replayMapping as mapping } from "../dist/contracts.js";
import { normalize, processSamples, readStoredSamples, replay, shiftDate } from "../dist/observations.js";
import { openStore } from "../dist/store.js";

const plan = JSON.parse(readFileSync(new URL("../fixtures/plan.json", import.meta.url)));
const slot = Date.parse("2026-01-01T12:30:00Z");
const stages = ["stove", "trough"];
const [dryer, bulb] = replay(slot, mapping, stages);

test("only registered source, mappings, bounded schedules and exact workflows", () => {
  assert.deepEqual(register(plan, mapping).plan, plan);
  for (const edit of [
    p => p.source.factory_id = "other", p => p.source.version = 2, p => p.source.intervalSeconds = 1,
    p => p.source.url = "https://other.test", p => p.source.connectionRef = "other",
    p => p.stove.steps.reverse(), p => p.trough.steps.push({ action: "eval" }),
    p => p.trough.steps[0].mappingRef = "other", p => p.stove.steps[1].rulesRef = "other",
    p => p.stove.on.source = "other", p => p.trough.key = p.stove.key,
    p => p.stove.steps[0].command = "ls", p => p.source.key = "x".repeat(9000),
  ]) {
    const copy = structuredClone(plan);
    edit(copy);
    assert.throws(() => register(copy, mapping));
  }
  assert.throws(() => openStore("postgres://postgres@localhost/blm_replay"));
  assert.throws(() => openStore("postgres://blm_replay_a@localhost/neondb"));
});

test("field minimization, equivalent timestamps, quality, signed difference and observation-only status", () => {
  const rows = [dryer, { ...dryer, time: "2026-01-01T18:00:00+05:30" }, bulb];
  const stoves = normalize(rows, mapping, ["stove"], slot);
  assert.equal(stoves.length, 1);
  assert.equal(processSamples("stove", stoves)[0].guidance, null);
  assert.equal(normalize(rows, mapping, [], slot).length, 0);
  assert.equal(normalize([...rows, { ...dryer, temperature: 41 }], mapping, ["stove"], slot)[0].quality, "conflict");
  assert.throws(() => normalize([{ ...dryer, unit: "F" }], mapping, stages, slot));
  assert.throws(() => normalize(Array(513).fill(bulb), mapping, stages, slot));
  assert.throws(() => normalize([{ ...dryer, factory_id: "other" }], mapping, stages, slot));
  for (const [dry, quality, difference] of [[31,"ok",4],[26,"reversed",-1],[null,"missing",null],[-300,"invalid",null]]) {
    const [point] = processSamples("trough", normalize([{ ...bulb, dry }], mapping, ["trough"], slot));
    assert.equal(point.quality, quality);
    assert.equal(point.difference, difference);
  }
  assert.equal(normalize([bulb], mapping, stages, slot - 1)[0].quality, "future");
  assert.equal(shiftDate("2026-01-01T17:59:59+05:30"), "2025-12-31");
  assert.equal(shiftDate("2026-01-01T18:00:00+05:30"), "2026-01-01");
  assert.equal(shiftDate("2026-01-02T00:00:00+05:30"), "2026-01-01");
});

test("stored observations must match their consumer, mapping, row identity, time and quality", () => {
  const [sample] = normalize([bulb], mapping, stages, slot);
  const record = { sensor: sample.sensor, source_at: new Date(slot), sample };
  const read = (row, kind = "trough", active = mapping) => readStoredSamples([row], kind, active);
  assert.deepEqual(read(record), [sample]);
  assert.throws(() => read(record, "stove"));
  assert.throws(() => read(record, "trough", { ...mapping, bulbs: { ...mapping.bulbs, sensors: ["other"] } }));
  assert.throws(() => read({ ...record, sensor: mapping.bulbs.sensors[1] }));
  assert.throws(() => read({ ...record, source_at: new Date(slot + 1000) }));
  assert.throws(() => readStoredSamples(Array(513).fill(record), "trough", mapping));
  for (const invalid of [
    null, [], { ...sample, factory_id: "other" }, { ...sample, guidance: 50 }, { ...sample, dry: "31" },
    { ...sample, wet: Infinity }, { ...sample, dry: null }, { ...sample, dry: 26 }, { ...sample, unit: "F" },
    { ...sample, quality: "unknown" }, { ...sample, collected: "invalid" }, { ...sample, utc: "invalid" },
    { ...sample, time: new Date(slot + 1).toISOString() }, { ...sample, collected: new Date(slot - 1).toISOString() },
  ]) assert.throws(() => read({ ...record, sample: invalid }));
  const [stove] = normalize([dryer], mapping, stages, slot);
  const stoveRecord = { ...record, sensor: stove.sensor, sample: stove };
  assert.deepEqual(read(stoveRecord, "stove"), [stove]);
  assert.throws(() => read(stoveRecord, "stove", { ...mapping, dryer: { ...mapping.dryer, sensor: "other" } }));
});

test("stored offsets and flagged readings survive retries without being promoted to fresh data", () => {
  for (const raw of [
    [{ ...bulb, time: "2026-01-01T18:00:00+05:30" }], [{ ...bulb, dry: null }], [{ ...bulb, dry: 26 }],
    [{ ...bulb, dry: -300 }], [bulb, { ...bulb, wet: 20 }], [{ ...bulb, time: new Date(slot + 1000).toISOString() }],
  ]) {
    const [sample] = normalize(raw, mapping, stages, slot);
    const row = { sensor: sample.sensor, source_at: new Date(sample.utc), sample };
    assert.deepEqual(readStoredSamples([row], "trough", mapping), [sample]);
  }
});
