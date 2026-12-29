// Disposable test cluster only. Never read application environment or accept a database URL.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { register, replayMapping } from "../dist/contracts.js";
import { replay, normalize, processSamples } from "../dist/observations.js";
import { openStore } from "../dist/store.js";
import { runDue } from "../dist/engine.js";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const plan = JSON.parse(readFileSync(new URL("../fixtures/plan.json", import.meta.url)));
const schema = readFileSync(new URL("../fixtures/replay.sql", import.meta.url), "utf8");

test("isolated PostgreSQL replay", { timeout: 120000 }, async t => {
  const adminPassword = randomUUID();
  const container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432", "-e", "POSTGRES_DB=blm_replay",
    "-e", "POSTGRES_PASSWORD=" + adminPassword,
    // The worker container shares the database network namespace. Require
    // password authentication on TCP loopback as well as the published port.
    "-e", "POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256", "postgres:17");
  t.after(() => docker("stop", "-t", "1", container));
  const port = docker("port", container, "5432/tcp").split(":").at(-1);
  const url = (user, password) => `postgres://${user}:${password}@127.0.0.1:${port}/blm_replay`;
  for (let i = 0; i < 50; i++) {
    if (docker("exec", container, "sh", "-c", "pg_isready -h 127.0.0.1 -U postgres || true").includes("accepting")) break;
    await sleep(200);
  }
  const admin = postgres(url("postgres", adminPassword), { max: 1 });
  const connections = [admin];
  const stores = [];
  try {
    await admin.unsafe(schema);
    const fixtures = {};
    for (const key of ["estate","a","b","restricted","revoked","stale","crash","retry","denied","expired","down","superseded","disabled","terminal","image","repeat","rollback","future","corrupt"]) {
      const id = randomUUID(), connection = randomUUID(), login = "blm_replay_" + key;
      await admin`insert into replay.factories values (${id},${key})`;
      const password = randomUUID();
      await admin.unsafe(`create role ${login} login password '${password}' in role blm_replay_runner`);
      const dsn = url(login, password);
      const scoped = postgres(dsn, { max: 1 });
      const store = openStore(dsn);
      stores.push(store);
      connections.push(scoped);
      fixtures[key] = { id, connection, dsn, scoped, store };
      if (key === "estate") continue;
      const config = register(plan, replayMapping);
      await admin`insert into replay.revisions values (${id},${connection},1,${admin.json(config.plan)},${admin.json(config.mapping)})`;
      await admin`insert into replay.bindings(factory_id,connection_id,revision,login,active,module_enabled,stove,trough,expires)
        values(${id},${connection},1,${login},true,${key !== "denied"},${!["restricted","disabled"].includes(key)},
          ${!["stale","disabled"].includes(key)},${new Date(Date.now() + (key === "expired" ? -1 : 1) * 3600000)})`;
    }
    const { a,b,estate,restricted,revoked,stale,crash,retry,denied,expired,down,superseded,disabled,terminal,image,repeat,rollback,future,corrupt } = fixtures;
    const run = (...args) => runDue(args[0], AbortSignal.timeout(10000), ...args.slice(1));
    const samples = claim => normalize(replay(claim.slot, claim.mapping, claim.enabled), claim.mapping, claim.enabled, Date.now());

    await t.test("the container receives only its own credential and TCP requires authentication", async () => {
      const secrets = Object.values(fixtures).map(f => new URL(f.dsn).password);
      assert.equal(new Set([adminPassword, ...secrets]).size, secrets.length + 1);
      const [rule] = await admin`select auth_method from pg_hba_file_rules
        where type='host' and address='127.0.0.1' order by rule_number limit 1`;
      assert.equal(rule.auth_method, "scram-sha-256");
    });

    await t.test("no estate binding, module denied, expired credentials or both switches off", async () => {
      const totals = await run([estate.store, denied.store, expired.store, disabled.store]);
      assert.equal(totals.claimed, 0);
      assert.equal(totals.failed, 0);
      assert.equal((await admin`select * from replay.runs`).length, 0);
    });

    await t.test("overlap and repeated wakeups produce one fetch per authorized factory, independent consumers", async () => {
      const peer = openStore(a.dsn);
      stores.push(peer);
      const results = await Promise.all([run([a.store, b.store]), run([peer])]);
      assert.equal(results.reduce((n,r) => n + r.fetched, 0), 2);
      assert.equal(results.reduce((n,r) => n + r.completed, 0), 6);
      assert.equal((await run([a.store,b.store])).claimed, 0);
      for (const client of [a,b]) {
        const rows = await client.scoped`select factory_id, result from replay.observations`;
        assert.equal(rows.length, 3);
        assert.ok(rows.every(row => row.factory_id === client.id && row.result));
      }
      assert.equal((await a.scoped`select * from replay.observations where factory_id=${b.id}`).length, 0);
      await assert.rejects(a.scoped`insert into replay.runs(factory_id,connection_id,revision,slot,stage)
        values(${b.id},${b.connection},1,now(),'source')`, { code: "42501" });
      await assert.rejects(a.scoped`update replay.bindings set stove=false`, { code: "42501" });
      await assert.rejects(a.scoped`select * from replay.factories`, { code: "42501" });
      await assert.rejects(admin`update replay.bindings set connection_id=${b.connection} where factory_id=${a.id}`);
      await assert.rejects(admin`delete from replay.factories where id=${a.id}`, { code: "23503" });
    });

    await t.test("a pending source cannot run before its slot even with an earlier retry time", async () => {
      await admin`insert into replay.runs(factory_id,connection_id,revision,slot,stage,next_at)
        values(${future.id},${future.connection},1,date_trunc('hour',now())+interval '2 hours','source',now()-interval '1 hour')`;
      const claim = await future.store.claim();
      const [row] = await future.scoped`select state,attempts from replay.runs where slot > now()`;
      assert.ok(claim);
      assert.equal(row.state, "pending");
      assert.equal(row.attempts, 0);
    });

    await t.test("single consumer, stale lease reclamation and stale token rejection", async () => {
      assert.equal((await run([restricted.store])).completed, 2);
      assert.equal((await restricted.scoped`select * from replay.observations where stage='stove'`).length, 0);
      const old = await stale.store.claim();
      await admin`update replay.runs set lease_until=now()-interval '1 second' where factory_id=${stale.id}`;
      const fresh = await stale.store.claim();
      assert.notEqual(old.token, fresh.token);
      assert.equal(await stale.store.finish(old, samples(old)), null);
      assert.equal(await stale.store.finish({ ...fresh, factory: b.id }, samples(fresh)), null);
      assert.equal(await stale.store.finish(fresh, samples(fresh)), true);
      assert.equal((await run([stale.store])).completed, 1);
      assert.equal((await stale.scoped`select * from replay.observations`).length, 1);
    });

    await t.test("revocation and revision changes fence in-flight commits", async () => {
      const c = await revoked.store.claim();
      await admin`update replay.bindings set active=false where factory_id=${revoked.id}`;
      assert.equal(await revoked.store.access(c), null);
      await admin`update replay.bindings set active=true where factory_id=${revoked.id}`;
      assert.equal(await revoked.store.finish(c, samples(c)), null);
      await assert.rejects(admin`delete from replay.bindings where factory_id=${revoked.id}`);
      await assert.rejects(admin`update replay.revisions set plan='{}' where factory_id=${superseded.id}`);
      const old = await superseded.store.claim();
      await admin`insert into replay.revisions select factory_id,connection_id,2,plan,mapping
        from replay.revisions where factory_id=${superseded.id}`;
      await admin`update replay.bindings set revision=2 where factory_id=${superseded.id}`;
      assert.equal(await superseded.store.finish(old, samples(old)), null);
      assert.equal((await admin`select * from replay.observations where factory_id in (${revoked.id},${superseded.id})`).length, 0);
    });

    await t.test("lost acknowledgement and duplicate delivery cannot replay the write", async () => {
      const c = await crash.store.claim();
      assert.equal(await crash.store.finish(c, samples(c)), true);
      assert.equal(await crash.store.finish(c, samples(c)), null);
      assert.equal((await run([crash.store])).fetched, 0);
      assert.equal((await crash.scoped`select * from replay.observations where result is not null`).length, 3);
    });

    await t.test("consumer retry is independent and reads only its own fields", async () => {
      const first = await run([retry.store], undefined, (stage, rows) => {
        assert.ok(rows.every(r => r.kind === stage));
        if (stage === "stove") throw new Error("unavailable");
        return processSamples(stage, rows);
      });
      assert.equal(first.failed, 1);
      assert.equal(first.completed, 2);
      assert.equal((await run([retry.store])).claimed, 0);
      await admin`update replay.runs set next_at=now() where factory_id=${retry.id} and stage='stove'`;
      const second = await run([retry.store]);
      assert.equal(second.fetched, 0);
      assert.equal(second.completed, 1);
    });

    await t.test("bad stored JSON blocks the whole consumer batch and retries without another fetch", async () => {
      const c = await corrupt.store.claim();
      await corrupt.store.finish(c, samples(c));
      const [row] = await admin`select sensor, sample from replay.observations
        where factory_id=${corrupt.id} and stage='trough' order by sensor limit 1`;
      const observed = [];
      const consume = (stage, rows) => {
        observed.push(stage);
        return processSamples(stage, rows);
      };
      for (const bad of [{ ...row.sample, extra: "unexpected" }, { ...row.sample, sensor: "unmapped" }]) {
        await admin`update replay.observations set sample=${admin.json(bad)}
          where factory_id=${corrupt.id} and sensor=${row.sensor}`;
        const attempt = await run([corrupt.store], undefined, consume);
        assert.equal(attempt.failed, 1);
        assert.equal(attempt.fetched, 0);
        assert.deepEqual(observed, ["stove"]);
        const points = await corrupt.scoped`select result from replay.observations where stage='trough'`;
        assert.equal(points.length, 2);
        assert.ok(points.every(point => point.result === null));
        const pending = await admin`update replay.runs set next_at=now()
          where factory_id=${corrupt.id} and stage='trough' and state='pending' and token is null`;
        assert.equal(pending.count, 1);
      }
      await admin`update replay.observations set sample=${admin.json(row.sample)}
        where factory_id=${corrupt.id} and sensor=${row.sensor}`;
      const recovered = await run([corrupt.store], undefined, consume);
      assert.equal(recovered.fetched, 0);
      assert.equal(recovered.completed, 1);
      assert.deepEqual(observed, ["stove", "trough"]);
      assert.equal((await corrupt.scoped`select * from replay.observations where result is not null`).length, 3);
    });

    await t.test("a later slot cannot duplicate an observation or refresh its original timestamp", async () => {
      const time = Date.parse("2026-01-01T12:30:00Z");
      const collector = async (_, mapping, enabled) => replay(time, mapping, enabled);
      await admin`insert into replay.runs(factory_id,connection_id,revision,slot,stage,next_at)
        values(${repeat.id},${repeat.connection},1,date_trunc('hour',now())-interval '1 hour','source',now()-interval '15 minutes')`;
      const totals = await run([repeat.store], collector);
      assert.equal(totals.fetched, 2);
      assert.equal(totals.completed, 6);
      const rows = await repeat.scoped`select sensor,sample from replay.observations order by sensor`;
      assert.equal(rows.length, 3);
      assert.ok(rows.every(r => Date.parse(r.sample.utc) === time));
    });

    await t.test("an invalid write rolls back the source and both downstream intents", async () => {
      const c = await rollback.store.claim();
      const rows = samples(c);
      await assert.rejects(rollback.store.finish(c, [...rows, { ...rows[0], kind: "unknown" }]));
      assert.equal((await rollback.scoped`select * from replay.observations`).length, 0);
      assert.equal((await rollback.scoped`select * from replay.runs`).length, 1);
      assert.equal(await rollback.store.finish(c, rows), true);
    });

    if (process.env.WORKER_TEST_IMAGE) await t.test("packaged non-root CLI shares only the disposable database network", () => {
      const invoke = (...args) => JSON.parse(execFileSync("docker", ["run", "--rm", "--read-only", "--memory", "192m",
        "--cpus", "0.5", "--network", "container:" + container, "-e", "WORKER_ENABLED=true", "-e", "WORKER_REPLAY_URLS",
        process.env.WORKER_TEST_IMAGE, ...args], {
        encoding: "utf8",
        env: { ...process.env, WORKER_REPLAY_URLS: JSON.stringify([image.dsn.replace(":" + port + "/", ":5432/")]) },
      }));
      assert.equal(invoke("run-due", "--once").completed, 3);
      assert.equal(invoke("run-due", "--once").claimed, 0);
      assert.ok(invoke("health").health[0].source_time);
    });

    await t.test("unavailable source and abandoned final lease become terminal", async () => {
      for (let attempt = 1; attempt <= 3; attempt++) {
        const totals = await run([down.store], async () => { throw new Error("source offline"); });
        assert.equal(totals.failed, 1);
        assert.ok(await terminal.store.claim());
        await admin`update replay.runs set next_at=now(),lease_until=case when state='running' then now() end
          where factory_id in (${down.id},${terminal.id})`;
      }
      assert.equal((await run([down.store,terminal.store])).claimed, 0);
      for (const item of [down,terminal]) assert.equal(Number((await item.store.health()).failures), 1);
    });
  } finally {
    await Promise.all(stores.map(s => s.close()));
    await Promise.all(connections.map(c => c.end({ timeout: 2 })));
  }
});
