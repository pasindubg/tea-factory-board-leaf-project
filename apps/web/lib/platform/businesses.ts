import "server-only";
import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { ownerDb } from "../neon/owner-db";
import { hashPassword } from "../neon/password";
import { ROLE_LABELS } from "./roles";
import { requireOperator } from "./session";

export class InputError extends Error {}

function field(form: FormData, key: string, max = 100) {
  const value = form.get(key);
  if (typeof value !== "string" || !value.trim() || value.trim().length > max)
    throw new InputError("Fill in all required fields within the length limits.");
  return value.trim();
}

function username(form: FormData) {
  const name = field(form, "username", 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(name))
    throw new InputError("Use 3–64 letters, numbers, dots, underscores or hyphens. Start with a letter or number.");
  return name;
}

function passwordHash(form: FormData) {
  const password = form.get("password");
  if (typeof password !== "string" || password.trim().length < 16 || password.length > 128)
    throw new InputError("Use a password of 16–128 characters.");
  if (password !== form.get("confirm")) throw new InputError("The passwords do not match.");
  return hashPassword(password);
}

export async function directory(slug?: string) {
  await requireOperator();
  const db = ownerDb();
  const businesses = await db<{slug: string; name: string; active: boolean; restricted: boolean}[]>`
    select w.slug, f.name, w.active, (s.require_mfa or s.require_device_approval) as restricted
    from public.workspace_settings w join public.factories f on f.id=w.factory_id
    join public.workspace_security_policies s using (factory_id)
    order by lower(f.name), w.slug`;
  const owners = slug && businesses.some(b => b.slug === slug) ? await db<{
    id: string; name: string; username: string | null; email: string; active: boolean
  }[]>`select u.id,u.name,u.username,u.email,u.active from public.users u
    join public.workspace_settings w using (factory_id)
    where w.slug=${slug} and u.role='owner' order by u.name,u.id` : [];
  return { businesses, owners };
}

async function addOwner(tx: TransactionSql, factory: string, form: FormData) {
  const id = randomUUID();
  const email = field(form, "email", 254).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new InputError("Enter a valid owner email.");
  const name = field(form, "ownerName");
  const login = username(form);
  const hash = passwordHash(form);
  const [existing] = await tx`select 1 from neon_auth."user" where lower(email)=${email}
    union all select 1 from public.users where lower(email)=${email} limit 1`;
  if (existing) throw new InputError("That email is already registered. Use a different owner email.");
  await tx`insert into neon_auth."user" (id,name,email,"emailVerified",role,banned,"createdAt","updatedAt")
    values (${id},${name},${email},false,'user',false,now(),now())`;
  await tx`insert into neon_auth.account (id,"accountId","providerId","userId",password,"createdAt","updatedAt")
    values (${randomUUID()},${id},'credential',${id},${hash},now(),now())`;
  const [role] = await tx`select id from public.access_roles where factory_id=${factory}
    and key='owner' and base_role='owner' and system_role and active`;
  if (!role) throw new InputError("This business has no active system owner role.");
  await tx`insert into public.users (id,factory_id,name,email,username,role,active,access_role_id)
    values (${id},${factory},${name},${email},${login},'owner',true,${role.id})`;
  return id;
}

// Provisioning is separate from the restricted module-grant role. Never accept a
// factory id, role or arbitrary Auth identity from a browser.
export async function manageBusiness(form: FormData) {
  const operator = await requireOperator();
  const action = form.get("action");
  const slug = field(form, "workspace", 63).toLowerCase();
  if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(slug))
    throw new InputError("Use letters, numbers and internal hyphens for the workspace code.");
  await ownerDb().begin(async tx => {
    const audit = async (factory: string, event: string, details: Record<string,string | boolean>) => {
      await tx`insert into public.workspace_policy_audit (factory_id,relation,operation,database_role,after)
        values (${factory},'platform',${event},${'platform/'+operator},${tx.json(details)})`;
    };
    if (action === "create") {
      const name = field(form, "business");
      const restricted = form.get("passwordOnly") !== "yes";
      const factory = randomUUID();
      await tx`insert into public.factories (id,name) values (${factory},${name})`;
      await tx`insert into public.workspace_settings (factory_id,slug) values (${factory},${slug})`;
      await tx`insert into public.workspace_security_policies (factory_id,require_mfa,require_device_approval)
        values (${factory},${restricted},${restricted})`;
      for (const [key, label] of Object.entries(ROLE_LABELS)) {
        await tx`insert into public.access_roles (factory_id,key,name,base_role,system_role)
          values (${factory},${key},${label},${key},true)`;
      }
      const owner = await addOwner(tx, factory, form);
      await audit(factory, "create", { slug, name, owner, restricted });
      return;
    }
    const [workspace] = await tx`select factory_id from public.workspace_settings
      where slug=${slug} and active for update`;
    if (!workspace) throw new InputError("This business is unavailable.");
    const factory = workspace.factory_id as string;
    if (action === "rename") {
      const name = field(form, "business");
      await tx`update public.factories set name=${name} where id=${factory}`;
      await audit(factory, action, { name });
    } else if (action === "add") {
      const owner = await addOwner(tx, factory, form);
      await audit(factory, action, { owner });
    } else if (action === "username" || action === "password") {
      const target = field(form, "owner", 36);
      const [owner] = await tx`select u.id from public.users u join neon_auth."user" a
        on a.id=u.id and lower(a.email)=lower(u.email)
        where u.factory_id=${factory} and u.id::text=${target} and u.role='owner' and u.active
          and u.id<>${operator} and a.banned is not true and coalesce(a.role,'user')='user'
        for update of u,a`;
      if (!owner) throw new InputError("Active owner not found in this business.");
      if (action === "username") {
        await tx`update public.users set username=${username(form)}
          where id=${owner.id} and factory_id=${factory} and role='owner'`;
      } else {
        const updated = await tx`update neon_auth.account set password=${passwordHash(form)},"updatedAt"=now()
          where "userId"=${owner.id} and "providerId"='credential' returning id`;
        if (updated.length !== 1) throw new InputError("Expected one password login for this owner.");
      }
      await tx`delete from neon_auth.session where "userId"=${owner.id}`;
      await audit(factory, action, { owner: owner.id });
    } else throw new InputError("Unknown action.");
  });
  return slug;
}
