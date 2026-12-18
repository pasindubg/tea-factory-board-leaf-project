"use server";

import { requireProfile } from "@/lib/profile";
import { mobileEnabled } from "@/lib/workspace-policy";
import { friendlyError } from "@/lib/errors";
import type { Role } from "@/lib/roles";
import { availableMobileFlows, availableWebFlows, mobileFlowsFor } from "@/lib/platform/user-feature-access";
import { visibleModules } from "@/lib/platform/visible-modules";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";

async function accessTarget(id: string) {
  const { supabase, profile: owner } = await requireProfile(["owner"]);
  const workspace = owner.workspace;
  if (!workspace) throw new Error("Workspace unavailable.");
  const { data, error } = await supabase.from("users").select("id,role,access_role_id,web_pages,mobile_flows,access_roles(system_role)")
    .eq("id", id).maybeSingle();
  if (error || !data) throw new Error(error ? friendlyError(error) : "User is unavailable.");
  const role = data.role as Role;
  const custom = (data.access_roles as unknown as { system_role: boolean } | null)?.system_role === false;
  const profile = { workspace, role, access_role_id: data.access_role_id, access_role_custom: custom };
  const possible = availableWebFlows(role);
  const possibleKeys = possible.map(flow => flow.key);
  const [defaultNav, maxNav] = await Promise.all([
    visibleModules(supabase, profile),
    visibleModules(supabase, { ...profile, web_pages: possibleKeys }),
  ]);
  const web = possible.filter(flow => flow.key === "personal-settings" || maxNav.some(module => module.key === flow.key));
  const defaultWeb = possible.filter(flow => flow.key === "personal-settings" ||
    defaultNav.some(module => module.key === flow.key)).map(flow => flow.key);
  const mobile = availableMobileFlows(role).filter(flow => mobileEnabled(workspace, flow.key));
  return { supabase, data, web, defaultWeb, mobile, role };
}

export async function getUserAccessOptions(id: string) {
  const { data, web, mobile, role, defaultWeb } = await accessTarget(id);
  return {
    role, web, mobile, defaultWeb, defaultMobile: mobileFlowsFor(role).filter(flow => mobile.includes(flow)).map(flow => flow.key),
    webPages: data.web_pages as string[] | null, mobileFlows: data.mobile_flows as string[] | null,
  };
}

export async function saveUserAccess(id: string, form: FormData): Promise<ListMutationResult> {
  const { supabase, data, web, mobile, role } = await accessTarget(id);
  function selection(field: string, options: readonly { key: string }[]) {
    const mode = form.get(field + "Mode");
    if (mode === "inherit") return null;
    if (mode !== "select") throw new Error("Choose an access mode.");
    const keys = form.getAll(field);
    if (keys.some(key => typeof key !== "string" || !options.some(option => option.key === key))) throw new Error("This flow is unavailable for the selected account.");
    return [...new Set(keys as string[])];
  }
  try {
    const webPages = role === "owner" ? null : selection("web", web);
    const mobileFlows = selection("mobile", mobile);
    let update = supabase.from("users").update({ web_pages: webPages, mobile_flows: mobileFlows })
      .eq("id", id).eq("role", role);
    update = data.access_role_id ? update.eq("access_role_id", data.access_role_id) : update.is("access_role_id", null);
    const result = await update.select("id").maybeSingle();
    if (result.error || !result.data) return { ok: false, error: result.error ? friendlyError(result.error) : "The user's role changed. Reopen access settings." };
    return { ok: true, notice: "User access saved." };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : "Could not save user access." };
  }
}
