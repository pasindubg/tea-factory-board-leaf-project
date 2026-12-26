// Isolated PostgreSQL regression test. No credentials or remote connections.
// From the repository root, install the test engine into a temporary directory:
//   scratch=$(mktemp -d)
//   npm install --prefix "$scratch" --ignore-scripts @electric-sql/pglite@0.6.4
//   cp packages/db/scripts/verify-pay-types.mjs "$scratch/"
//   node "$scratch/verify-pay-types.mjs"
// The three identity functions below simulate one signed-in owner and module grants.
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const sql = async (q) => {
  try {
    return (await db.exec(q)).at(-1)?.rows;
  } catch (e) {
    console.error(e.code, e.message, e.where, e.position, q.slice(0, 85));
    process.exit(1);
  }
};
const fails = async (q, code) =>
  assert.rejects(db.exec(q), (e) => e.code === code || (code === "23503" && e.code === "23001"));
const uid = (n) => "'10000000-0000-4000-8000-00000000000" + n + "'";
const [f, t, w, a, f2] = [1, 2, 3, 4, 5].map(uid);
await sql(`create role authenticated;create role anon;
create table factories(id uuid primary key);insert into factories values (${f});
create table workspace_module_grants(module text constraint workspace_module_known check(true));
create function current_user_role() returns text language sql stable as $$select 'owner'::text$$;
create function current_factory_id() returns uuid language sql stable as $$select ${f}::uuid$$;
create function current_workspace_policy() returns jsonb language sql stable as $$select '{"modules":["employees","payroll"]}'::jsonb$$;`);
for (let i = 92; i <= 100; i++) {
  const dir = "packages/db/drizzle/";
  const script = fs.readFileSync(dir + fs.readdirSync(dir).find((x) => x.startsWith(String(i).padStart(4, "0") + "_")), "utf8");
  await sql("begin");
  for (const part of script.split("--> statement-breakpoint")) await sql(part);
  await sql("commit");
  console.log("applied", i);
  if (i === 99) {
    // A record written by the older UI must survive an upgrade for the owner to correct.
    await sql("update workforce_shifts set start_min=1350, duration=240");
  }
  if (i === 92)
    await sql(`insert into workforce_types values(${t},${f},'Rubber Worker',true,false,false);
 insert into workforce_employees values(${w},${f},'Sunil',${t});
 insert into payroll_rates(factory_id,type_id,day,basis,regular,base,ot) values(${f},${t},'2026-12-01','Daily',480,1500,200);
 insert into workforce_shifts(factory_id,worker_id,day,crop,task,start_min,duration,unpaid) values(${f},${w},'2026-12-01','General','test',300,240,0)`);
}
await sql(
  `insert into factories values(${f2});set role authenticated;set request.jwt.claims='{"sub":"${a.slice(1, -1)}"}'`,
);
await sql("reset role");
const foreign = "'" + (await sql(`select id from workforce_pay_types where factory_id=${f2} limit 1`))[0].id + "'";
await sql("set role authenticated");
await fails(`insert into workforce_pay_types(factory_id,name,basis) values(${f2},'bad','Daily')`, "42501");
await fails(`update workforce_employees set pay_type_id=${foreign}`, "P9005");
await fails("delete from payroll_periods", "42501");
await fails("update payroll_overrides set reason='rewrite'", "42501");
await fails("delete from workforce_pay_types where basis='Daily'", "23503");
await fails("update workforce_pay_types set basis='Ledger' where basis='Daily'", "P9003");
const types = await sql("select * from workforce_pay_types");
assert.equal(types.length, 3);
const [d, h, l] = ["Daily", "Hourly", "Ledger"].map((b) => "'" + types.find((t) => t.basis === b).id + "'");
const review = async () => (await sql("select payroll_review('2026-12-01') as r"))[0].r;
assert.equal((await review()).shifts[0].pay_type_id, d.slice(1, -1));
assert.equal((await sql("select workforce_pay_options() p"))[0].p.assignments.length, 1);
await fails(`update workforce_employees set pay_type_id=${h}`, "P9005");
const addRate = `insert into payroll_rates(factory_id,type_id,day,pay_type_id,regular,base,ot) values(${f},${t},'2026-12-01',${h},480,300,400)`;
await sql(addRate);
await fails(addRate, "23505");
const shift = (
  day,
  id,
  start = 600,
) => `insert into workforce_shifts(factory_id,worker_id,day,activity_id,task,start_min,duration,unpaid,pay_type_id)
select ${f},${w},'2026-12-0${day}',activity_id,'test',${start},240,0,${id} from workforce_shifts limit 1`;
await fails(shift(1, h), "P9004");
await sql(shift(1, d));
await fails(shift(2, l), "P9005");
await sql(shift(2, h));
const close = (r) =>
  `insert into payroll_periods(factory_id,day,version) values(${f},'2026-12-01','${r.version}')`;
const legacy = await review();
assert.equal(legacy.shifts[0].start_min, 1350);
assert.equal(legacy.shifts[0].duration, 240);
await fails(close(legacy), "P9010");
await fails("update workforce_shifts set start_min=1201 where start_min=1350", "23514");
await sql("update workforce_shifts set start_min=300 where start_min=1350");
await fails(shift(5, h, 1201), "23514");
await sql(shift(5, h, 1200));
await sql(shift(6, h, 0));
await fails(shift(6, h, 1), "23P01");
assert.deepEqual((await review()).shifts.filter(s=>s.day >= "2026-12-05").map(s=>[s.start_min,s.duration]), [[1200,240],[0,240]]);
console.log("PASS same-date writes, exact midnight split, legacy correction and close guard");
await sql("update workforce_employees set pay_type_id=" + h);
await sql(shift(3, "null"));
assert.equal((await review()).shifts.find((s) => s.day === "2026-12-03").pay_type_id, h.slice(1, -1));
const old = await review();
const override = (id, n) =>
  `insert into payroll_overrides(factory_id,worker_id,day,revision,pay_type_id,reason) values(${f},${w},'2026-12-01',${n},${id},'test')`;
await sql(override(h, 1));
await fails(override(h, 1), "P9006");
await fails(close(old), "P9006");
await sql(override("null", 2));
const open = await review();
await sql(close(open));
await fails("delete from workforce_shifts", "P9001");
await fails(override(d, 3), "P9001");
await fails(
  `insert into payroll_adjustments(factory_id,worker_id,day,kind,amount) values(${f},${w},'2026-12-01','Advance',80)`,
  "P9001",
);
await sql("update payroll_rates set base=500");
const frozen = await review();
assert.deepEqual(frozen.rates, open.rates);
assert.equal(frozen.closedBy, a.slice(1, -1));
console.log(
  "PASSED migration, tenant scope, legacy shift, eligibility, duplicates, split day, revisions, stale review, locks, immutable snapshot",
);
await sql(
  'reset role; create or replace function current_workspace_policy() returns jsonb language sql stable as $$select \'{"modules":["employees"]}\'::jsonb$$; set role authenticated',
);
assert.equal((await sql("select workforce_pay_options() as x"))[0].x, null);
assert.equal((await sql("select * from workforce_pay_types")).length, 0);
await fails("select payroll_review('2026-12-01')", "42501");
await fails("delete from workforce_shifts", "P9001");
console.log("PASS permissions, default assignment, foreign workspace, audit, disabled module and lock");
await db.close();
