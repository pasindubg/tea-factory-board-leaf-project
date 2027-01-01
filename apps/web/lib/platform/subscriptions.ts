import "server-only";
import type { TransactionSql } from "postgres";
import { ownerDb } from "../neon/owner-db";
import { requireOperator } from "./session";
import { deployedPrograms } from "./automation-catalog";
import { moduleChange } from "./products";
import type { Entitlement } from "./roles";

async function asOperator<T>(work: (tx: TransactionSql) => Promise<T>) {
  const id = await requireOperator();
  return ownerDb().begin(async tx => {
    await tx`set local role blm_module_operator`;
    await tx`select set_config('blm.operator_id', ${id}, true)`;
    return work(tx);
  });
}

// The platform grants access. Only a factory owner can start the process.
async function automationFactory(tx: TransactionSql, slug: string) {
  const [row] = await tx<{factory_id: string}[]>`
    select w.factory_id from public.workspace_settings w
    join public.workspace_module_grants g using (factory_id)
    where w.slug = ${slug} and w.active and g.module = 'scheduled-automations'`;
  if (!row) throw new Error("Scheduled Automations is unavailable.");
  return row.factory_id;
}

export async function automationAccess(slug: string) {
  return asOperator(async tx => {
    const factory = await automationFactory(tx,slug);
    const assigned = await tx<{program_key:string; label:string}[]>`
      select program_key, label from public.automation_processes where factory_id = ${factory}`;
    const programs = new Map(assigned.map(p=>[p.program_key,{key:p.program_key,label:p.label,assigned:true}]));
    for (const p of deployedPrograms()) {
      if (p.factoryId === factory && !programs.has(p.key)) {
        programs.set(p.key,{key:p.key,label:p.label,assigned:false});
      }
    }
    return [...programs.values()];
  });
}

export async function changeAutomationAccess(form: FormData) {
  const slug = form.get("workspace");
  const key = form.get("program");
  const action = form.get("action");
  if (typeof slug !== "string" || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) ||
      typeof key !== "string" || !/^[a-z][a-z0-9-]{0,47}$/.test(key) ||
      (action !== "grant" && action !== "revoke")) throw new Error("Invalid automation request.");
  await asOperator(async tx => {
    const factory = await automationFactory(tx,slug);
    if (action === "grant") {
      const p = deployedPrograms().find(p=>p.factoryId === factory && p.key === key);
      if (!p) throw new Error("Program unavailable for this business.");
      await tx`insert into public.automation_processes (factory_id, program_key, label, runner_login)
        values (${factory}, ${p.key}, ${p.label}, ${p.login}) on conflict (factory_id,program_key) do nothing`;
    } else {
      await tx`delete from public.automation_processes where factory_id = ${factory} and program_key = ${key}`;
    }
    await tx`insert into public.workspace_policy_audit (factory_id, relation, operation, database_role, after)
      values (${factory}, 'automation_processes', ${action === "grant" ? "INSERT" : "DELETE"},
        current_user || '/' || current_setting('blm.operator_id'), ${tx.json({program:key})})`;
  });
  return slug;
}

export async function subscriptions() {
  return asOperator(async tx => tx<{ slug: string; active: boolean; modules: Entitlement[] }[]>`
    select w.slug, w.active, array(select g.module from public.workspace_module_grants g
      where g.factory_id = w.factory_id order by g.module) as modules
    from public.workspace_settings w order by w.slug`);
}

export async function updateSubscription(form: FormData) {
  return asOperator(async tx => {
    const { slug, product, enable } = moduleChange(form);
    const [row] = await tx`select factory_id from public.workspace_settings where slug = ${slug} and active`;
    if (!row) throw new Error("Workspace unavailable.");
    if (enable) {
      await tx`insert into public.workspace_module_grants(factory_id,module)
        values (${row.factory_id},${product}) on conflict do nothing`;
    } else {
      await tx`delete from public.workspace_module_grants where factory_id = ${row.factory_id} and module = ${product}`;
    }
  });
}
