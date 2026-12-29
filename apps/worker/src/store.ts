import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { register, type Consumer, type Mapping, type Stage } from "./contracts.js";
import { maxBatchSize, readStoredSamples, type Sample, type StoredObservation } from "./observations.js";

interface Scope {
  factory: string;
  connection: string;
  revision: number;
  generation: string;
  mapping: Mapping;
  enabled: Consumer[];
  interval: number;
}
export interface Claim extends Scope {
  slot: number;
  stage: Stage;
  token: string;
}
type Tx = postgres.TransactionSql;

// Only the disposable replay database is supported. One authenticated login
// binds one connection. No generic SQL, tenant selector or owner URL on the CLI.
export function openStore(dsn: string) {
  const url = new URL(dsn);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || url.pathname !== "/blm_replay"
    || !/^blm_replay_[a-z0-9]{1,32}$/.test(url.username) || url.search || url.hash) {
    throw new Error("Expected scoped replay login");
  }
  const local = ["127.0.0.1", "localhost", "postgres"].includes(url.hostname);
  const db = postgres(dsn, {
    max: 1, prepare: false, connect_timeout: 5, idle_timeout: 5,
    ssl: local ? false : { rejectUnauthorized: true },
    connection: { statement_timeout: 5000, lock_timeout: 1500, idle_in_transaction_session_timeout: 5000 },
  });

  async function scope(tx: Tx): Promise<Scope | null> {
    await tx`select pg_advisory_xact_lock(hashtextextended(session_user::text,0))`;
    const [b] = await tx`
      select b.factory_id, b.connection_id, b.revision, b.generation, b.stove, b.trough, r.plan, r.mapping
      from replay.bindings b join replay.revisions r using(factory_id,connection_id,revision)
      join pg_roles p on p.rolname = session_user
      where b.login = session_user and current_user = session_user and current_database() = 'blm_replay'
        and not p.rolsuper and not p.rolbypassrls and not p.rolcreaterole and not p.rolcreatedb
        and b.active and b.module_enabled and b.expires > clock_timestamp() and (b.stove or b.trough)`;
    if (!b) return null;
    const { plan, mapping } = register(b.plan, b.mapping);
    return {
      factory: b.factory_id, connection: b.connection_id, revision: b.revision,
      generation: b.generation, mapping, interval: plan.source.intervalSeconds,
      enabled: (["stove", "trough"] as const).filter(key => b[key] === true),
    };
  }

  async function claim(): Promise<Claim | null> {
    return db.begin(async tx => {
      const s = await scope(tx);
      if (!s) return null;
      await tx`insert into replay.runs(factory_id, connection_id, revision, slot, stage)
        values(${s.factory}, ${s.connection}, ${s.revision},
          to_timestamp(floor(extract(epoch from now()) / ${s.interval}::int) * ${s.interval}::int), 'source')
        on conflict do nothing`;
      // A crash on the final attempt must not leave an immortal running row.
      await tx`update replay.runs set state='failed', token=null, lease_until=null
        where factory_id=${s.factory} and connection_id=${s.connection} and revision=${s.revision}
        and state='running' and attempts=3 and lease_until <= now()`;
      const token = randomUUID();
      const [row] = await tx`with due as (
        select factory_id,connection_id,slot,stage from replay.runs
        where factory_id=${s.factory} and connection_id=${s.connection} and revision=${s.revision}
        and slot <= now() and mod(extract(epoch from slot), ${s.interval}::int) = 0
        and attempts < 3 and ((state='pending' and next_at <= now()) or (state='running' and lease_until <= now()))
        order by next_at, slot, stage for update skip locked limit 1
      ) update replay.runs r set state='running', token=${token}, lease_until=clock_timestamp()+interval '30 seconds',
        attempts=attempts+1 from due d
        where (r.factory_id,r.connection_id,r.slot,r.stage)=(d.factory_id,d.connection_id,d.slot,d.stage)
        returning r.slot, r.stage`;
      return row ? { ...s, token, slot: row.slot.getTime(), stage: row.stage } : null;
    });
  }

  // Re-open the identity gate at access and commit. No transaction spans I/O.
  async function owned<T>(c: Claim, work: (tx: Tx, s: Scope) => Promise<T>) {
    return db.begin(async tx => {
      const s = await scope(tx);
      if (!s || c.generation !== s.generation || c.revision !== s.revision ||
          c.factory !== s.factory || c.connection !== s.connection) return null;
      const [run] = await tx`select stage from replay.runs where factory_id=${s.factory} and connection_id=${s.connection}
        and revision=${s.revision} and slot=${new Date(c.slot)} and stage=${c.stage} and state='running'
        and token=${c.token} and lease_until > clock_timestamp() for update`;
      if (!run) return null;
      return work(tx, s);
    });
  }

  async function access(c: Claim) {
    return owned(c, async (tx, s) => {
      const { mapping, enabled } = s;
      if (c.stage === "source") return { mapping, enabled, samples: [] };
      const rows = await tx<StoredObservation[]>`
        select sensor, source_at, sample from replay.observations
        where factory_id=${s.factory} and connection_id=${s.connection}
          and revision=${s.revision} and slot=${new Date(c.slot)} and stage=${c.stage}
        order by source_at limit ${maxBatchSize + 1}`;
      return { mapping, enabled, samples: readStoredSamples(rows, c.stage, mapping) };
    });
  }

  async function finish(c: Claim, output: Sample[] | null) {
    return owned(c, async (tx, s) => {
      const slot = new Date(c.slot);
      if (output && c.stage === "source") {
        for (const stage of s.enabled) {
          await tx`insert into replay.runs(factory_id,connection_id,revision,slot,stage)
            values (${s.factory},${s.connection},${s.revision},${slot},${stage})`;
        }
        if (output.length) {
          const values = output.map(sample => ({
            factory_id: s.factory, connection_id: s.connection, revision: s.revision, slot,
            stage: sample.kind, sensor: sample.sensor, source_at: new Date(sample.utc), sample: tx.json(sample),
          }));
          await tx`insert into replay.observations ${tx(values)}
            on conflict (factory_id,connection_id,stage,sensor,source_at) do nothing`;
        }
      } else if (output) {
        const changed = await tx`update replay.observations o set result=x.item
          from jsonb_array_elements(${tx.json(output)}::jsonb) x(item)
          where o.factory_id=${s.factory} and o.connection_id=${s.connection} and o.revision=${s.revision}
          and o.slot=${slot} and o.stage=${c.stage} and o.result is null
          and o.sensor=x.item->>'sensor' and o.source_at=(x.item->>'utc')::timestamptz`;
        if (changed.count !== output.length) throw new Error("Incomplete consumer commit");
      }
      const done = await tx`update replay.runs set
        state=case when ${output !== null} then 'done' when attempts >= 3 then 'failed' else 'pending' end,
        next_at=clock_timestamp()+interval '60 seconds' * attempts,
        completed_at=case when ${output !== null} then clock_timestamp() end, token=null, lease_until=null
        where factory_id=${s.factory} and connection_id=${s.connection} and revision=${s.revision}
        and slot=${slot} and stage=${c.stage} and token=${c.token} and lease_until > clock_timestamp()`;
      if (done.count !== 1) throw new Error("Lost lease");
      return true;
    });
  }

  async function health() {
    return db.begin(async tx => {
      const s = await scope(tx);
      if (!s) return null;
      const [summary] = await tx`select max(completed_at) as last_success,
        count(*) filter (where state='failed') as failures,
        least(min(case when state='running' then lease_until else next_at end)
          filter (where state in ('pending','running')),
          to_timestamp((floor(extract(epoch from now()) / ${s.interval}::int)+1)*${s.interval}::int)) as next_attempt,
        (select max(source_at) from replay.observations where factory_id=${s.factory} and connection_id=${s.connection}
          and revision=${s.revision} and sample->>'quality'='ok' and result is not null) as source_time
        from replay.runs where factory_id=${s.factory} and connection_id=${s.connection} and revision=${s.revision}`;
      return { ...summary, lagSeconds: summary.source_time ? Math.floor((Date.now() - summary.source_time.getTime()) / 1000) : null };
    });
  }
  return { claim, access, finish, health, close: () => db.end({ timeout: 2 }) };
}
export type Store = ReturnType<typeof openStore>;
