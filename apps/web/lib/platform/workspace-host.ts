import "server-only";

// A host can narrow a membership. Only the authenticated database decides
// which factory owns the account. Never derive identity from proxy headers.
export function workspaceHost(headers: Pick<Headers, "get">, fallback?: string) {
  const host = (headers.get("host") ?? fallback ?? "").toLowerCase();
  const forwarded = headers.get("x-forwarded-host");
  if (!/^[a-z0-9.-]+(:[0-9]{1,5})?$/.test(host)
    || headers.get("forwarded") !== null || (forwarded !== null && forwarded.toLowerCase() !== host)) return null;
  const pin = process.env.BLM_WORKSPACE_SLUG;
  const valid = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(s);
  if (pin !== undefined && !valid(pin)) return null;
  try {
    if (process.env.BLM_WORKSPACE_HOSTS !== undefined) {
      const map = JSON.parse(process.env.BLM_WORKSPACE_HOSTS);
      if (!map || typeof map !== "object" || Array.isArray(map) || !Object.hasOwn(map, host)
        || !Object.values(map).every(valid) || (pin && pin !== map[host])) return null;
      return { slug: map[host] as string };
    }
    // Existing single-site installations use the registered site origin.
    const local = process.env.NODE_ENV !== "production" && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
    const site = process.env.NEXT_PUBLIC_SITE_URL;
    if (!local && host !== process.env.VERCEL_URL && (!site || new URL(site).host !== host)) return null;
    return { slug: pin };
  } catch { return null; }
}

export function mobileHost(request: Request) {
  return workspaceHost(request.headers, new URL(request.url).host);
}
