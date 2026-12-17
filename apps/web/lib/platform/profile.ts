import { availableWebFlows, webFlowForPage } from "./user-feature-access";
import { visibleModules } from "./visible-modules";
import { readWorkspace, workspaceAllows, type Workspace } from "./workspace-policy";
import { workspaceHost } from "./workspace-host";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { createClient, getAuthUser } from "@/lib/db/session";
import { friendlyError } from "@/lib/errors";
import { withTenantDataScope } from "@/lib/platform/tenant-data";
import { currentJobActor } from "@/lib/jobs/context";
import {
  MANAGEMENT_ROLES,
  getDefaultRoles,
  getPageDefinition,
  pagesForModule,
  roleHome,
  roleMayPerformPageAction,
  type Role,
  type RolePageAction,
} from "@/lib/platform/roles";

export type Profile = {
  id: string;
  name: string;
  role: Role;
  factory_id: string;
  active: boolean | null;
  access_role_id: string | null;
  access_role_name: string | null;
  /**
   * True only when a factory-defined CUSTOM role narrows this user below their
   * base role. Every user is assigned an access role — the seeded ones
   * ("Owner", "Manager", …) mirror the base role exactly and narrow nothing —
   * so `access_role_id` being set says nothing on its own. Anything deciding
   * "is this user's base role fully intact?" must read this flag, not the id.
   */
  access_role_custom: boolean;
  web_pages?: string[] | null;
  workspace?: Workspace;
};

/**
 * Shared auth resolution used by both gates below.
 *
 * - unauthenticated → /login
 * - no profile row (orphaned auth user) → signed out, /login
 * - deactivated → signed out, /login
 */
async function resolveProfile() {
  // A job installs who it acts as, so the gates below resolve from memory
  // rather than a cookie — which is why signing out no longer stops an import,
  // and why a row no longer costs several auth round trips.
  const jobActor = currentJobActor();
  if (jobActor) {
    const workspace = await readWorkspace(jobActor.supabase, jobActor.profile);
    if (!workspace) throw new Error("Workspace unavailable.");
    return { ...jobActor, profile: { ...jobActor.profile, workspace } };
  }

  const supabase = await createClient();

  let user = null;
  try {
    user = await getAuthUser();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("fetch failed") || msg.includes("network") || msg.includes("ECONNREFUSED") || msg.includes("unreachable")) {
      redirect("/login?error=session_refresh_failed");
    }
    throw new Error("Could not verify your session right now — please retry.");
  }
  if (!user) redirect("/login");

  const loaded = await readProfile(supabase, user.id);
  if (!loaded.profile) {
    if (loaded.reason === "no_profile") {
      redirect("/auth/signout?error=no_profile");
    }
    if (loaded.reason === "deactivated") {
      redirect("/auth/signout?error=deactivated");
    }
    throw new Error(loaded.reason);
  }
  const profile = loaded.profile;
  const workspace = await readWorkspace(supabase, profile);
  const host = workspaceHost(await headers());
  if (!host || !workspace || (host.slug && host.slug !== workspace.slug) || profile.id !== user.id) redirect("/no-web-access");

  return {
    supabase: withTenantDataScope(supabase, {
      factoryId: profile.factory_id,
      actorUserId: profile.id, modules: workspace.modules,
    }),
    profile: { ...profile, workspace },
  };
}

/**
 * Reads one user's profile with whatever client it is handed.
 *
 * Split out because a job has no session and must never redirect() — a gate
 * deep inside the loop reaching redirect("/login") is what aborted a running
 * import on sign-out. Failure is RETURNED; the caller decides what to do.
 */
export async function readProfile(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
): Promise<{ profile: Profile; reason: null } | { profile: null; reason: string }> {
  const { data, error } = await supabase
    .from("users")
    .select("id, name, role, factory_id, active, access_role_id, web_pages")
    .eq("id", userId)
    .single();
  if (error && error.code !== "PGRST116") {
    return { profile: null, reason: `Could not load your factory profile. ${friendlyError(error)}` };
  }
  if (!data) return { profile: null, reason: "no_profile" };

  const { data: personalProfile, error: personalProfileError } = await supabase
    .from("user_profiles")
    .select("full_name")
    .eq("user_id", userId)
    .maybeSingle();
  if (personalProfileError) {
    return { profile: null, reason: `Could not load your personal profile. ${friendlyError(personalProfileError)}` };
  }

  let accessRoleName: string | null = null;
  let accessRoleCustom = false;
  if (data.access_role_id) {
    const { data: accessRole, error: accessRoleError } = await supabase
      .from("access_roles")
      .select("name, system_role")
      .eq("id", data.access_role_id)
      .maybeSingle();
    if (accessRoleError) {
      return { profile: null, reason: `Could not load your access role. ${friendlyError(accessRoleError)}` };
    }
    accessRoleName = accessRole?.name ?? null;
    accessRoleCustom = accessRole?.system_role === false;
  }

  const profile: Profile = {
    ...(data as Profile),
    name: String(personalProfile?.full_name ?? data.name).trim() || data.name,
    access_role_name: accessRoleName,
    access_role_custom: accessRoleCustom,
  };
  if (profile.active === false) return { profile: null, reason: "deactivated" };
  return { profile, reason: null };
}

/**
 * Resolves the signed-in user's profile and gates by a static role list.
 * Role not allowed here → redirected to their home module.
 */
export async function requireProfile(allowed: readonly Role[] = MANAGEMENT_ROLES) {
  const { supabase, profile } = await resolveProfile();
  if (!allowed.includes(profile.role)) redirect(await permittedHome(supabase, profile));
  return { supabase, profile };
}

/**
 * Like requireProfile but checks the per-factory module_permissions table
 * for dynamic access overrides. Owner always passes. Falls back to the
 * hardcoded defaults in MODULES when no override row exists.
 */
export async function requireModuleAccess(moduleKey: string, sharedFlows?: readonly string[]) {
  if (sharedFlows) {
    const context = await resolveProfile();
    if (!workspaceAllows(context.profile.workspace, moduleKey)) {
      redirect(await permittedHome(context.supabase, context.profile, moduleKey));
    }
    if (context.profile.role === "owner") return context;
    if (context.profile.web_pages != null) {
      const visible = await visibleModules(context.supabase, context.profile);
      if (!visible.some(mod => sharedFlows.includes(mod.key))) redirect(await permittedHome(context.supabase, context.profile));
      return context;
    }
  }
  const pageKey = pagesForModule(moduleKey)[0]?.key;
  if (pageKey) return requirePageAccess(pageKey);

  const { supabase, profile } = await resolveProfile();

  if (!workspaceAllows(profile.workspace, moduleKey)) {
    redirect(await permittedHome(supabase, profile, moduleKey));
  }
  // Owners bypass role overrides only within enabled products.
  if (profile.role !== "owner") {
    const { data: override, error: permissionError } = await supabase
      .from("module_permissions")
      .select("allowed_roles")
      .eq("module_key", moduleKey)
      .maybeSingle();
    // Permission lookup failures must fail closed. Falling back to defaults on
    // a database error could grant access that this factory explicitly revoked.
    if (permissionError) {
      throw new Error(`Could not verify module permission. ${friendlyError(permissionError)}`);
    }

    const allowed: string[] = override?.allowed_roles ?? [...getDefaultRoles(moduleKey)];
    if (!allowed.includes(profile.role)) redirect(await permittedHome(supabase, profile));
  }

  return { supabase, profile };
}

type ExplicitPagePermission = {
  can_view: boolean;
  can_create: boolean;
  can_update: boolean;
  can_delete: boolean;
} | null;

async function explicitPagePermission(
  supabase: Awaited<ReturnType<typeof resolveProfile>>["supabase"],
  profile: Profile,
  pageKey: string,
): Promise<ExplicitPagePermission> {
  if (!profile.access_role_id) return null;
  const { data, error } = await supabase
    .from("role_page_permissions")
    .select("can_view, can_create, can_update, can_delete")
    .eq("role_id", profile.access_role_id)
    .eq("page_key", pageKey)
    .maybeSingle();
  if (error) throw new Error(`Could not verify page permission. ${friendlyError(error)}`);
  return data as ExplicitPagePermission;
}

async function fallbackModuleAccess(
  supabase: Awaited<ReturnType<typeof resolveProfile>>["supabase"],
  profile: Profile,
  pageKey: string,
) {
  const page = getPageDefinition(pageKey);
  if (!page) return false;
  if (!page.roles.includes(profile.role)) return false;
  if (page.moduleKey === "personal-settings") return true;

  const { data: override, error } = await supabase
    .from("module_permissions")
    .select("allowed_roles")
    .eq("module_key", page.moduleKey)
    .maybeSingle();
  if (error) throw new Error(`Could not verify module permission. ${friendlyError(error)}`);
  const allowed = override?.allowed_roles ?? [...getDefaultRoles(page.moduleKey)];
  return allowed.includes(profile.role);
}

async function permittedHome(
  supabase: Awaited<ReturnType<typeof resolveProfile>>["supabase"],
  profile: Profile,
  deniedPageKey?: string,
) {
  const deniedFlow = deniedPageKey && webFlowForPage(deniedPageKey);
  const destinations = (await visibleModules(supabase, profile)).filter(mod => mod.key !== deniedFlow);
  const first = destinations.find(mod => mod.href === roleHome(profile.role)) ?? destinations[0];
  if (first) return first.href;
  const settings = availableWebFlows(profile.role).some(flow => flow.key === "personal-settings");
  return settings && deniedFlow !== "personal-settings" && (profile.web_pages == null || profile.web_pages.includes("personal-settings"))
    ? "/dashboard/settings" : "/no-web-access";
}

// "Overview" and "My settings" are every signed-in user's landing/personal
// pages — a custom role's explicit deny rows (created with every page denied
// by default, see createAccessRole) must never block them, or a role that
// never had these two pages explicitly re-enabled gets redirected away from
// its own dashboard home in a loop. Base-role access (page.roles) still applies.
const ALWAYS_VIEWABLE_PAGES = new Set(["overview", "personal-settings"]);

// A custom role's `role_page_permissions` rows are seeded once, for every
// page that existed at the time the role was created (see createAccessRole).
// A page added to PAGE_DEFINITIONS afterwards has no row for that role at
// all — that must mean "not yet granted", never "fall back to the base
// role's default access". Otherwise every existing custom role silently
// inherits full base-role access to any brand-new page the moment it ships.
async function resolvePageViewAccess(
  supabase: Awaited<ReturnType<typeof resolveProfile>>["supabase"],
  profile: Profile,
  pageKey: string,
) {
  if (profile.access_role_id) {
    const explicit = await explicitPagePermission(supabase, profile, pageKey);
    return explicit?.can_view ?? false;
  }
  return fallbackModuleAccess(supabase, profile, pageKey);
}

/** Gates a concrete dashboard page. Custom-role rows are fail-closed. */
export async function requirePageAccess(pageKey: string) {
  const { supabase, profile } = await resolveProfile();
  const page = getPageDefinition(pageKey);
  if (!page) throw new Error(`Unknown page permission key: ${pageKey}`);
  if (!workspaceAllows(profile.workspace, page.moduleKey)) {
    redirect(await permittedHome(supabase, profile, pageKey));
  }
  if (profile.role === "owner") return { supabase, profile };
  // The page's base `roles` list is a hard ceiling — a custom role's explicit
  // permission row can only narrow it, never widen it. Without this check, a
  // role tightened out of a page's base roles (e.g. accountant removed from
  // an owner/manager/supervisor-only page) keeps viewing it forever via a
  // stale `can_view: true` row granted back when it was still allowed.
  if (!page.roles.includes(profile.role)) redirect(await permittedHome(supabase, profile, pageKey));

  if (profile.web_pages != null) {
    if (!profile.web_pages.includes(webFlowForPage(pageKey))) redirect(await permittedHome(supabase, profile, pageKey));
    if (!profile.access_role_custom) return { supabase, profile };
  }
  const allowed = ALWAYS_VIEWABLE_PAGES.has(pageKey)
    ? await fallbackModuleAccess(supabase, profile, pageKey)
    : await resolvePageViewAccess(supabase, profile, pageKey);
  if (!allowed) redirect(await permittedHome(supabase, profile, pageKey));
  return { supabase, profile };
}

/**
 * Enforces an explicit custom-role CRUD setting in addition to page access.
 * The static base role remains a hard upper boundary so permissions cannot
 * elevate an account beyond the project's RLS policies.
 */
export async function requirePagePermission(pageKey: string, action: RolePageAction) {
  const { supabase, profile } = await requirePageAccess(pageKey);
  if (profile.role === "owner") return { supabase, profile };
  const page = getPageDefinition(pageKey);
  if (!page || !roleMayPerformPageAction(profile.role, page, action)) redirect(await permittedHome(supabase, profile));

  const explicit = await explicitPagePermission(supabase, profile, pageKey);
  if (explicit) {
    const allowed = action === "view"
      ? explicit.can_view
      : action === "create"
        ? explicit.can_create
        : action === "update"
          ? explicit.can_update
          : explicit.can_delete;
    if (!allowed) redirect(await permittedHome(supabase, profile));
  }
  return { supabase, profile };
}

/**
 * Applies the factory's dynamic module permission first, then narrows a
 * specific command to its allowed roles. Use this for mutations in modules
 * that are readable by a wider audience (for example accountant read-only).
 */
export async function requireModuleRole(moduleKey: string, allowedRoles: readonly Role[], sharedFlows?: readonly string[]) {
  const { supabase, profile } = await requireModuleAccess(moduleKey, sharedFlows);
  if (!allowedRoles.includes(profile.role)) redirect(await permittedHome(supabase, profile));
  return { supabase, profile };
}

/**
 * The collector record linked to this user (weighings attribute to it).
 */
export async function collectorForUser(
  supabase: Awaited<ReturnType<typeof requireProfile>>["supabase"],
  userId: string,
) {
  const { data, error } = await supabase
    .from("collectors")
    .select("id, name, area")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(`Could not resolve the collector profile. ${friendlyError(error)}`);
  return data as { id: string; name: string; area: string | null } | null;
}
