import "server-only";
import { mobileHost } from "../workspace-host";
import { readWorkspace, workspaceMobileFlows } from "../workspace-policy";
import { mobileFlowsFor, type MobileFlow } from "@/lib/platform/user-feature-access";
import { NextResponse } from "next/server";
import { createNeonClient } from "./data-client";
import { withTenantDataScope } from "@/lib/tenant-data";
import { roleMayRegisterSuppliers, type Role } from "@/lib/roles";

export { sessionFromSetCookie, cookieForSession, mobileSessionProof } from "./session-cookie";

export function bearer(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export const unauthorized = () => NextResponse.json({ error: "Not signed in." }, { status: 401, headers: { "Cache-Control": "no-store" } });

export async function mobileProfileForToken(
  accessToken: string, allowedRoles: readonly Role[], deviceId?: string, proof?: string,
) {
  const db = createNeonClient({ accessToken, deviceId, mobileSessionProof: proof });
  const [identity, factory, bound] = await Promise.all([
    db.rpc("request_uid"), db.rpc("current_factory_id"), db.rpc("device_is_bound"),
  ]);
  if (identity.error || factory.error || !identity.data || !factory.data) return unauthorized();
  const scope = { factoryId: String(factory.data), actorUserId: String(identity.data) };
  const supabase = withTenantDataScope(db, { ...scope, modules: [] });
  const { data, error } = await supabase.from("users")
    .select("id, name, role, factory_id, supplier_id, mobile_flows, web_pages, active").eq("id", String(identity.data)).maybeSingle();
  if (error || !data) return unauthorized();
  const profile = data as { id: string; name: string; role: Role; web_pages?: string[] | null; mobile_flows?: string[] | null; factory_id: string; supplier_id: string | null; active: boolean | null };
  if (profile.active === false || !allowedRoles.includes(profile.role)) {
    return NextResponse.json({ error: "This account cannot perform this mobile operation." }, { status: 403 });
  }
  if (bound.error && roleMayRegisterSuppliers(profile.role)) {
    return NextResponse.json({ error: "Could not verify your mobile session. Try again." }, { status: 503 });
  }
  const workspace = await readWorkspace(supabase, profile);
  if (!workspace || workspace.factoryId !== String(factory.data) || profile.id !== String(identity.data)) return unauthorized();
  // Narrow before bootstrap, resource, registration and command handlers see the profile.
  const mobile_flows = workspaceMobileFlows(workspace, profile.role, profile.mobile_flows);
  return { profile: { ...profile, mobile_flows, workspace }, supabase: withTenantDataScope(db, { ...scope, modules: workspace.modules }), deviceBound: !bound.error && bound.data === true };
}

/** Domain requests from drivers and field officers require an active session on this phone. */
export async function requireMobileProfile(request: Request, allowedRoles: readonly Role[], flow?: MobileFlow) {
  const token = bearer(request);
  if (!token) return unauthorized();
  const caller = await mobileProfileForToken(token, allowedRoles,
    request.headers.get("x-device-id") ?? undefined,
    request.headers.get("x-mobile-session-proof") ?? undefined);
  if (caller instanceof Response) return caller;
  const host = mobileHost(request);
  if (!host || (host.slug && host.slug !== caller.profile.workspace.slug)) return unauthorized();
  if (roleMayRegisterSuppliers(caller.profile.role) && !caller.deviceBound) return unauthorized();
  if (flow && !mobileFlowsFor(caller.profile.role, caller.profile.mobile_flows).some(item => item.key === flow)) {
    return NextResponse.json({ error: "Your account does not have access to this mobile flow." }, { status: 403 });
  }
  return caller;
}
