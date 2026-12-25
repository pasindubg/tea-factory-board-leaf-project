import "server-only";
import type { TransactionSql } from "postgres";
import { ownerDb } from "../neon/owner-db";
import { requireOperator } from "./session";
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
