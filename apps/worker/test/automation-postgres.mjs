// Use only a disposable local database. No real endpoint, account or customer data.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import postgres from "postgres";
import { runAutomation } from "../dist/automation.js";

const docker = (...args) => execFileSync("docker",args,{encoding:"utf8"}).trim();
const migration = readFileSync(new URL("../../../packages/db/drizzle/0101_scheduled_automations.sql", import.meta.url),"utf8");

test("isolated automation access and latest-only writes", {timeout:60000}, async t => {
  const secret = randomUUID();
  const cid = docker("run","--rm","-d","-p","127.0.0.1::5432","-e","POSTGRES_PASSWORD="+secret,
    "-e","POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256","postgres:17");
  t.after(()=>docker("stop","-t","1",cid));
  const port = docker("port",cid,"5432/tcp").split(":").at(-1);
  for (let i=0;i<50;i++) {
    if (docker("exec",cid,"sh","-c","pg_isready -h 127.0.0.1 -U postgres || true").includes("accepting")) break;
    await sleep(200);
  }
  const connections = [];
  function connect(user,password) {
    const db = postgres("postgres://"+user+":"+password+"@127.0.0.1:"+port+"/postgres",{max:1});
    connections.push(db);
    return db;
  }
  const admin = connect("postgres",secret);
  const a = randomUUID(), b = randomUUID(), estate = randomUUID();
  const login = id => "blm_run_" + id.replaceAll("-","") + "_gltea";
  const read = (db, id, role, work) => db.begin(async tx => {
    await tx`select set_config('test.factory',${id},true),set_config('test.role',${role},true)`;
    await tx`set local role authenticated`;
    return work(tx);
  });
  try {
    await admin.unsafe(`
      create role anon; create role authenticated; create role blm_module_operator nologin noinherit;
      create table factories(id uuid primary key);
      create table workspace_policy_audit(factory_id uuid, relation text, operation text, database_role text, after jsonb);
      alter table workspace_policy_audit enable row level security;
      grant insert on workspace_policy_audit to blm_module_operator;
      create table workspace_settings(factory_id uuid primary key references factories, active boolean);
      create table workspace_module_grants(factory_id uuid references factories,module text,
        constraint workspace_module_known check(module='production'),primary key(factory_id,module));
      create table workspace_security_policies(factory_id uuid primary key references factories,require_mfa boolean,require_device_approval boolean);
      alter table workspace_settings enable row level security;
      alter table workspace_security_policies enable row level security;
      alter table workspace_module_grants enable row level security;
      create function current_factory_id() returns uuid language sql stable as $$select current_setting('test.factory',true)::uuid$$;
      create function current_user_role() returns text language sql stable as $$select current_setting('test.role',true)$$;
      create function current_workspace_policy() returns jsonb language sql stable security definer set search_path=pg_catalog as $$
        select jsonb_build_object('modules',jsonb_agg(module)) from public.workspace_module_grants where factory_id=public.current_factory_id()$$;`);
    await admin.unsafe(migration);
    for(const id of [a,b,estate]) {
      await admin`insert into factories values(${id})`;
      await admin`insert into workspace_settings values(${id},true)`;
      await admin`insert into workspace_security_policies values(${id},false,false)`;
      if(id!==estate) await admin`insert into workspace_module_grants values(${id},'scheduled-automations')`;
    }
    const assign = id => admin.begin(async tx=>{
      await tx`set local role blm_module_operator`;
      await tx`select set_config('blm.operator_id',${randomUUID()},true)`;
      await tx`insert into automation_processes(factory_id, program_key,label,runner_login)
        values(${id},'gltea-kumudu','Fixture',${login(id)})`;
      await tx`insert into workspace_policy_audit(factory_id, relation, operation, database_role, after)
        values (${id}, 'automation_processes', 'INSERT', current_user || '/' || current_setting('blm.operator_id'), '{"program":"gltea-kumudu"}')`;
    });
    await assert.rejects(assign(estate),e=>e.code==="23503");
    await assign(a);
    await assign(b);
    assert.equal((await admin`select * from workspace_policy_audit`).length,2);
    assert.equal((await admin`select workspace_search_product('automations.processes') as product`)[0].product,"scheduled-automations");
    await assert.rejects(admin`insert into automation_processes(factory_id,program_key,label,runner_login)
      values(${a},'other','Cross-tenant',${login(estate)})`,e=>e.code==="23514");
    const pwd = randomUUID();
    await admin.unsafe("create role "+login(a)+" login in role blm_automation_runner password '"+pwd+"'");
    const runner = connect(login(a),pwd);
    const setActive = (id,active) => read(admin,id,"owner",tx=>tx`update automation_processes set enabled=${active} returning id`);
    const sample = (minutes,value) => ({sourceAt:new Date(Date.now()-minutes*60_000).toISOString(),value});
    const enabled = () => admin`update automation_processes set next_due_at=null where factory_id=${a}`;
    const latest = () => read(admin,a,"owner",tx=>tx`select latest,source_at from automation_processes`);
    await t.test("business owners cannot grant programs or access another factory",async()=>{
      assert.equal((await read(admin,a,"owner",tx=>tx`select id from automation_processes`)).length,1);
      assert.equal((await read(admin,estate,"owner",tx=>tx`select id from automation_processes`)).length,0);
      assert.equal((await read(admin,a,"manager",tx=>tx`select id from automation_processes`)).length,0);
      assert.equal((await read(admin,a,"owner",tx=>tx`update automation_processes set enabled=true where factory_id=${b}`)).count,0);
      await assert.rejects(read(admin,a,"owner",tx=>tx`update automation_processes set latest='{}'::jsonb`),e=>e.code==="42501");
      await assert.rejects(read(admin,a,"owner",tx=>tx`update automation_processes set interval_minutes=1`),e=>e.code==="23514");
      await assert.rejects(read(admin,a,"owner",tx=>tx`delete from automation_processes`),e=>e.code==="42501");
      await assert.rejects(read(admin,a,"owner",tx=>tx`insert into automation_processes(factory_id,program_key) values(${a},'fake')`),e=>e.code==="42501");
    });
    await t.test("only an enabled assignment runs, with one current result",async()=>{
      const collect = async()=>sample(5,20);
      assert.equal((await runAutomation(runner,collect)).status,"idle");
      await setActive(a,true); await setActive(b,true);
      assert.equal((await runner`select factory_id from automation_processes`).length,1);
      await assert.rejects(runner`select latest from automation_processes`,e=>e.code==="42501");
      assert.equal((await runAutomation(runner,collect,"other")).status,"idle");
      assert.equal((await runAutomation(runner,collect)).status,"updated");
      assert.equal((await runAutomation(runner,collect)).status,"idle");
      await enabled();
      assert.equal((await runAutomation(runner,async()=>sample(6,10))).status,"unchanged");
      assert.deepEqual((await latest())[0].latest,{value:20});
      await enabled();
      assert.equal((await runAutomation(runner,async()=>sample(1,30))).status,"updated");
      const result = await latest();
      assert.equal(result.length,1);
      assert.deepEqual(result[0].latest,{value:30});
    });
    await t.test("interval changes cancel pending work and control the next due time",async()=>{
      await read(admin,a,"owner",tx=>tx`update automation_processes set interval_minutes=15`);
      assert.equal((await runAutomation(runner,async()=>sample(2,30))).status,"unchanged");
      const [row] = await runner`select extract(epoch from next_due_at-now()) as delay,
        extract(epoch from next_due_at) % 300 as offset_seconds from automation_processes`;
      assert.equal(Number(row.offset_seconds),0);
      assert.ok(Number(row.delay) > 590 && Number(row.delay) <= 900);
      assert.equal((await runAutomation(runner,async()=>sample(0,40))).status,"idle");
    });
    await t.test("pause and removal fence writes even during collection",async()=>{
      await enabled();
      await runAutomation(runner,async()=>{await setActive(a,false);return sample(0,40)});
      assert.deepEqual((await latest())[0].latest,{value:30});
      await setActive(a,true);
      await runAutomation(runner,async()=>{
        await admin`delete from workspace_module_grants where factory_id=${a}`;
        return sample(0,50);
      });
      assert.equal((await latest()).length,0);
      assert.equal((await runAutomation(runner,async()=>sample(0,60))).status,"idle");
      assert.equal((await read(admin,b,"owner",tx=>tx`select id from automation_processes`)).length,1);
    });
  } finally {
    await Promise.all(connections.map(db=>db.end({timeout:1})));
  }
});
