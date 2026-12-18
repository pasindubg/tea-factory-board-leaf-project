import { getAccessToken } from "@/lib/neon/auth";
import { mobileBoundary, mobileError, mobileJson } from "@/lib/mobile-app";
import { MOBILE_APP_ROLES, roleMayRegisterSuppliers } from "@/lib/roles";
import { mobileHost } from "@/lib/workspace-host";
import { mobileProfileForToken, bearer, cookieForSession, mobileSessionProof, unauthorized } from "@/lib/neon/mobile-session";

export async function POST(request: Request) {
  return mobileBoundary(async () => {
    const session = bearer(request);
    if (!session) return unauthorized();

    const { token, error } = await getAccessToken(cookieForSession(session));
    if (error) return mobileError("Could not verify your session. Try again.", 503);
    if (!token) return unauthorized();
    const host = mobileHost(request);
    if (!host) return unauthorized();
    const proof = mobileSessionProof(session);
    const caller = await mobileProfileForToken(token, MOBILE_APP_ROLES, request.headers.get("x-device-id") ?? undefined, proof);
    if (caller instanceof Response) return caller;
    if (roleMayRegisterSuppliers(caller.profile.role) && !caller.deviceBound) return unauthorized();
    if (!caller.profile.mobile_flows.length || (host.slug && host.slug !== caller.profile.workspace.slug)) return unauthorized();
    return mobileJson({ token, proof });
  });
}
