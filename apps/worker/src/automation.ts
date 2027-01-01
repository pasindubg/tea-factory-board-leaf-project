import postgres from "postgres";
import { collectKumudu } from "./gltea-http.js";

const program = "gltea-kumudu";
const endpoint = "ep-sweet-river-azg84cej.c-3.ap-southeast-1.aws.neon.tech";

export function productionConnection(raw: string) {
  const url = new URL(raw);
  if (!["postgres:","postgresql:"].includes(url.protocol) || url.hostname !== endpoint ||
      url.pathname !== "/neondb" || url.port || url.hash || !url.password ||
      !/^blm_run_[0-9a-f]{32}_gltea$/.test(url.username) ||
      (url.search && url.search !== "?sslmode=require" && url.search !== "?sslmode=verify-full")) {
    throw new Error("Invalid scoped production connection");
  }
  url.search = "";
  return url.href;
}

// Only a pre-provisioned login may claim its own enabled process. RLS checks
// the workspace and subscription on both statements. No network I/O in a transaction.
export async function runAutomation(db: postgres.Sql, collect: () => Promise<{sourceAt:string} & Record<string, unknown>>, programKey = program) {
  // EventBridge delivers within the scheduled minute. Anchor the next due
  // time to the five-minute slot so delivery jitter cannot skip a tick.
  const [claim] = await db`
    update public.automation_processes
       set lease = gen_random_uuid(), lease_until = now() + interval '90 seconds',
           next_due_at = date_bin(interval '5 minutes', now(), timestamptz '2000-01-01 00:00:00+00')
                         + interval_minutes * interval '1 minute'
     where runner_login = session_user and program_key = ${programKey} and enabled
       and (next_due_at is null or next_due_at <= now())
       and (lease_until is null or lease_until <= now())
       and current_user = session_user
       and not pg_has_role(session_user, 'authenticated', 'member')
       and not pg_has_role(session_user, 'blm_module_operator', 'member')
       and exists (select 1 from pg_roles where rolname = session_user
         and not (rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))
       and not has_table_privilege(session_user, 'public.automation_processes', 'INSERT')
       and not has_table_privilege(session_user, 'public.automation_processes', 'DELETE')
    returning id, revision, lease`;
  if (!claim) return {status:"idle"};
  try {
    const {sourceAt, ...latest} = await collect();
    const result = await db`
      update public.automation_processes
        set latest = ${db.json(JSON.parse(JSON.stringify(latest)))}::jsonb, source_at = ${sourceAt}::timestamptz,
            last_success_at = now(), last_failure_at = null, lease = null, lease_until = null
      where id = ${claim.id} and revision = ${claim.revision} and lease = ${claim.lease}
        and lease_until > now() and enabled and runner_login = session_user
        and ${sourceAt}::timestamptz <= now()
        and (source_at is null or source_at < ${sourceAt}::timestamptz)
      returning id`;
    if (result.count) return {status:"updated"};
    await db`update public.automation_processes set lease = null, lease_until = null
      where id = ${claim.id} and revision = ${claim.revision} and lease = ${claim.lease}
        and lease_until > now() and enabled and runner_login = session_user`;
    return {status:"unchanged"};
  } catch {
    await db`update public.automation_processes set last_failure_at = now(), lease = null, lease_until = null
      where id = ${claim.id} and revision = ${claim.revision} and lease = ${claim.lease}
        and lease_until > now() and enabled and runner_login = session_user`;
    throw new Error("Automation collection failed");
  }
}

export async function runLive() {
  if (process.env.BLM_AUTOMATION_MODE !== "production") return {status:"disabled"};
  const url = productionConnection(process.env.BLM_AUTOMATION_DATABASE_URL ?? "");
  const db = postgres(url, {
    max:1, prepare:false, connect_timeout:5, idle_timeout:5,
    ssl:{rejectUnauthorized:true},
    connection:{statement_timeout:5000,lock_timeout:1500,idle_in_transaction_session_timeout:5000},
  });
  try {
    return await runAutomation(db,() => collectKumudu({
      username:process.env.GLTEA_USERNAME ?? "", password:process.env.GLTEA_PASSWORD ?? "",
    },Date.now(),AbortSignal.timeout(30_000)));
  } catch {
    // Do not expose response bodies, connection details or vendor credentials.
    throw new Error("Automation run failed");
  } finally {
    await db.end({timeout:2});
  }
}
