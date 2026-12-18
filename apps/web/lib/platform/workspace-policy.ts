import "server-only";
import { MODULES, type Entitlement, type Role } from "./roles";
import { mobileFlowsFor, type MobileFlow } from "./user-feature-access";

import { products, mobileProducts } from "./products";

export type Workspace = Readonly<{
  factoryId: string;
  slug: string;
  modules: readonly Entitlement[];
}>;

// Optional compatibility filter for installations that used the pilot registry.
export function parsePilotWorkspace(
  factoryId: string,
  raw: string,
  pinnedSlug?: string,
): Workspace | null {
  if (!factoryId) return null;
  let rows: unknown;
  try { rows = JSON.parse(raw); } catch { return null; }
  if (!Array.isArray(rows)) return null;
  const ids = new Set<string>();
  const slugs = new Set<string>();
  let match: Workspace | null = null;
  for (const row of rows) {
    if (!row || typeof row !== "object" || Object.keys(row).some(k => !["factoryId", "slug", "modules"].includes(k))) return null;
    const { factoryId: id, slug, modules } = row;
    if (typeof id !== "string" || !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id) || ids.has(id)
      || typeof slug !== "string" || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) || slugs.has(slug)
      || !Array.isArray(modules) || !modules.every(key => products.includes(key))
      || new Set(modules).size !== modules.length) return null;
    ids.add(id);
    slugs.add(slug);
    if (id === factoryId && (pinnedSlug === undefined || pinnedSlug === slug)) match = { factoryId, slug, modules };
  }
  return match;
}

type WorkspaceClient = Pick<Awaited<ReturnType<typeof import("@/lib/db/session").createClient>>, "rpc">;

export async function readWorkspace(
  client: WorkspaceClient,
  profile: { id: string; factory_id: string; active: boolean | null },
): Promise<Workspace | null> {
  if (!profile.id || profile.active !== true) return null;
  const { data, error } = await client.rpc("current_workspace_policy");
  if (error || !data || typeof data !== "object") return null;
  const { factory_id, slug, modules } = data;
  if (factory_id !== profile.factory_id || typeof slug !== "string"
    || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)
    || !Array.isArray(modules) || !modules.every(key => products.includes(key))
    || new Set(modules).size !== modules.length) return null;

  // Previous pilot installations may keep an additional allowlist. It can
  // narrow database grants only. The persisted slug is the membership pin.
  const configured = process.env.BLM_WORKSPACES;
  const pin = process.env.BLM_WORKSPACE_SLUG;
  if (pin !== undefined && pin !== slug) return null;
  const ceiling = configured === undefined ? products : parsePilotWorkspace(factory_id, configured, pin)?.modules;
  if (!ceiling) return null;
  return { factoryId: factory_id, slug, modules: modules.filter(key => ceiling.includes(key)) };
}

export function workspaceAllows(workspace: Workspace | null | undefined, key: string): boolean {
  if (!workspace) return false;
  // Account administration is independent of the factory's purchased products.
  if (["personal-settings", "users", "roles", "user-devices"].includes(key)) return true;
  const product = key === "auction" ? "auction" : MODULES.find(mod => mod.key === key)?.entitlement;
  return !!product && workspace.modules.includes(product);
}

export function mobileEnabled(workspace: Workspace, flow: MobileFlow) {
  return workspace.modules.includes(mobileProducts[flow]);
}

export function workspaceMobileFlows(workspace: Workspace, role: Role, assigned?: readonly string[] | null) {
  return mobileFlowsFor(role, assigned).filter(flow => mobileEnabled(workspace, flow.key)).map(flow => flow.key);
}
