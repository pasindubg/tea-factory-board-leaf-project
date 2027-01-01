import { elements, factory, text, type Node } from "./gltea-dom.js";
import { normalize, processSamples } from "./observations.js";
import { replayMapping, mappingSchema } from "./contracts.js";

const sensors = ["01", "02", "03", "04", "05", "06"];
const columns = ["Time", "Wet", "Dry", "Difference", "Dryer1", "Dryer2"];
const day = 86_400_000;
const mapping = mappingSchema.parse({
  ...replayMapping, unit: "F", dryer: {ref: "stove-sensor", sensor: "dryer-2"},
  bulbs: {ref: "trough-hygrometers", sensors: sensors.map(id => "hygrometer-" + id)},
});

export function shiftStart(now: number) {
  return new Date(now - 12.5 * 3600_000).toISOString().slice(0, 10);
}

function requireValid(ok: unknown): asserts ok {
  if (!ok) throw new Error("Invalid GLTea history");
}

function columnNames(block: string) {
  return [...block.matchAll(/addColumn\(\s*['"]\w+['"]\s*,\s*['"](\w+)['"]/g)].map(m=>m[1]);
}

function sharedCharts(script: string, start: number) {
  const raw = script.match(/\bvar\s+my_2d\s*=\s*(\[[\s\S]*?\])\s*;/)?.[1];
  const duplicate = script.match(/\bvar\s+books\s*=\s*JSON\.parse\(\s*'([^']+)'\s*\)/)?.[1];
  requireValid(raw && duplicate);
  const rows = JSON.parse(raw);
  requireValid(Array.isArray(rows) && rows.length <= 999 && JSON.stringify(rows) === JSON.stringify(JSON.parse(duplicate)));
  const tables = new Map<string,unknown[][]>();
  for (const [i, sensor] of sensors.entries()) {
    const key = "ABCDEF"[i];
    const block = script.split("function drawChart" + key + "()")[1]?.split("chart.draw")[0]
      .replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
    requireValid(block && columnNames(block).join() === columns.join() &&
      block.match(/Hygrometer (0[1-6])/g)?.join() === "Hygrometer " + sensor &&
      [...new Set(block.match(/[A-F](?:Wet|Dry)/g))].sort().join() === key + "Dry," + key + "Wet" &&
      block.match(/<=60/g)?.length === 2 && block.match(/\/10/g)?.length === 4 &&
      block.includes("Dtemp1") && block.includes("Dtemp2"));
    const values = rows.map(row => {
      const clock = row.Time;
      requireValid(typeof clock === "string" && /^\d\d:\d\d:\d\d$/.test(clock));
      const date = new Date(start + (clock < "18:00:00" ? day : 0) + 6 * 3600_000).toISOString().slice(0,10);
      requireValid(row.Date === date);
      const integers = ["Dtemp1","Dtemp2",key+"Wet",key+"Dry"].map(field => {
        const v = row[field];
        requireValid(/^-?\d{1,5}$/.test(String(v)));
        return Number(v);
      });
      const [a,b,wet,dry] = integers;
      const bulbs = Math.min(wet,dry) > 60 ? [wet / 10,dry / 10,(dry - wet) / 10] : [null,null,null];
      const both = a >= 75 && a < 300 && b >= 75 && b < 300;
      return [clock, ...bulbs, both || (a > 75 && a < 300 && b < 75) ? a : null,
        both || (b > 75 && b < 300 && a < 75) ? b : null];
    });
    tables.set(sensor,[columns,...values]);
  }
  return tables;
}

function extract(document: Node, start: number) {
  const tables = new Map<string,unknown[][]>();
  const add = (label: string, rows: unknown[][]) => {
    const ids = new Set([...label.matchAll(/\bHygrometer\s+(0[1-6])\b/g)].map(m=>m[1]));
    const id = [...ids][0];
    requireValid(ids.size === 1 && !tables.has(id));
    tables.set(id, rows);
  };
  for (const table of elements(document,"table")) {
    const rows = elements(table,"tr").map(row=>row.childNodes.filter(n=>"tagName" in n && ["th","td"].includes(n.tagName)).map(text));
    if (rows[0]?.join() !== columns.join()) continue;
    let label = elements(table,"caption").map(text).join(" ");
    for (let parent = table.parentNode; parent && !label.includes("Hygrometer"); parent = "parentNode" in parent ? parent.parentNode : null) {
      label = parent.childNodes.filter(n=>"tagName" in n && /^h[1-6]$/.test(n.tagName)).map(text).join(" ");
    }
    add(label,rows);
  }
  if (tables.size) return tables;
  const scripts = elements(document,"script").map(text);
  const shared = scripts.filter(s=>/\bvar\s+my_2d\s*=/.test(s));
  if (shared.length) {
    requireValid(shared.length === 1);
    return sharedCharts(shared[0],start);
  }
  for (const script of scripts) {
    for (const block of script.split(/(?=\bfunction\s+\w+\s*\()/)) {
      if (!block.includes("Hygrometer")) continue;
      const arrays = [...block.matchAll(/\b(arrayToDataTable|addRows)\s*\(\s*(\[\s*\[[\s\S]*?\]\s*,?\s*\])\s*[,)]/g)];
      if (!arrays.length) continue;
      requireValid(arrays.length === 1 && arrays[0][2].length < 300_000);
      // Read data literals only. Never evaluate the vendor's JavaScript.
      const rows = JSON.parse(arrays[0][2].replace(/'([A-Za-z0-9:_. -]*)'/g,'"$1"').replace(/,\s*]/g,"]"));
      if (arrays[0][1] === "addRows") rows.unshift(columnNames(block));
      add(block,rows);
    }
  }
  return tables;
}

function number(input: unknown) {
  if (input === null || input === "") return null;
  requireValid((typeof input === "string" || typeof input === "number") && /^-?\d{1,5}(?:\.\d{1,5})?$/.test(String(input)));
  return Number(input);
}

export function readHistory(document: Node, now: number) {
  const heading = ["h1","h2","h3","h4","h5","h6"].flatMap(tag => elements(document,tag).map(text)).join(" ");
  const bounds = [...heading.matchAll(/Hygrometers History Data\s*:\s*(\d{4}-\d\d-\d\d \d\d:\d\d)\s+to\s+(\d{4}-\d\d-\d\d \d\d:\d\d)/g)];
  requireValid(heading.includes(factory) && bounds.length === 1);
  const start = Date.parse(shiftStart(now) + "T18:00:00+05:30");
  const [first,last] = bounds[0].slice(1).map(s => Date.parse(s.replace(" ","T") + ":00+05:30"));
  requireValid(first === start && last >= start && last <= start + day);
  const tables = extract(document,start);
  requireValid(tables.size === sensors.length);
  const latest = sensors.map(sensor => {
    const rows = tables.get(sensor);
    requireValid(rows && rows.length > 1 && rows.length <= 1000 && Array.isArray(rows[0]) && rows[0].join() === columns.join());
    let time = -1;
    let data: (number|null)[] = [];
    for (const row of rows.slice(1)) {
      requireValid(Array.isArray(row) && row.length === 6 && typeof row[0] === "string" &&
        /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(row[0]));
      const clock = row[0].length === 5 ? row[0] + ":00" : row[0];
      let at = Date.parse(shiftStart(now) + "T" + clock + "+05:30");
      if (at < start || (at === start && time > start)) at += day;
      requireValid(at >= time && at <= last + 59_000 && at <= now);
      const values = row.slice(1).map(number);
      if (at === time) {
        data = data.map((v,i) => {
          requireValid(v === null || values[i] === null || v === values[i]);
          return v ?? values[i];
        });
      } else data = values;
      time = at;
    }
    const [wet,dry,difference,dryer1,dryer2] = data;
    requireValid(wet === null || dry === null || difference === null || Math.abs(dry-wet-difference) <= 0.11);
    return {time,wet,dry,dryer1,dryer2};
  });
  const head = latest[0];
  requireValid(latest.every(r=>r.time === head.time && r.dryer1 === head.dryer1 && r.dryer2 === head.dryer2));
  requireValid(latest.some(r=>[r.wet,r.dry,r.dryer2].some(v=>v !== null && v !== 0)));
  const time = new Date(head.time).toISOString();
  const rows = [
    {kind:"stove", sensor:mapping.dryer.sensor, temperature: head.dryer2, time, unit:"F"},
    ...latest.map(({wet,dry},i) => ({kind:"trough",sensor:mapping.bulbs.sensors[i],wet,dry,time,unit:"F"})),
  ];
  const samples = normalize(rows,mapping,["stove","trough"],now);
  return {
    sourceAt: time,
    stove: processSamples("stove",samples.filter(s=>s.kind==="stove"))[0],
    troughs: processSamples("trough",samples.filter(s=>s.kind==="trough")),
  };
}
