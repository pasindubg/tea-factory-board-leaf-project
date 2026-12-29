import "server-only";

// The direct Host remains authoritative. Vercel can add a single RFC 7239
// hop. Accept it only when it confirms the configured HTTPS origin.
export function forwardingMatchesHost(h: Pick<Headers, "get">, host: string) {
  const proxyHost = h.get("x-forwarded-host");
  if (proxyHost !== null && proxyHost.toLowerCase() !== host.toLowerCase()) return false;
  const forwarded = h.get("forwarded");
  if (process.env.BLM_RUNTIME === "node") {
    const origin = h.get("origin");
    const proto = h.get("x-forwarded-proto");
    if (forwarded !== null || h.get("host") !== host || (origin !== null && origin !== `https://${host}`)) return false;
    // In HTTPS mode the edge must strip client forwarding headers and set its own.
    return process.env.BLM_PROXY_MODE === "https"
      ? proxyHost === host && proto === "https"
      : process.env.BLM_PROXY_MODE === "direct" && (proxyHost === null || proxyHost === host) && (proto === null || proto === "http");
  }
  if (forwarded === null) return true;
  if (process.env.VERCEL !== "1" || proxyHost !== host || h.get("host") !== host || h.get("x-forwarded-proto") !== "https"
    || forwarded.includes(",")) return false;

  const params = new Map<string, string>();
  for (const part of forwarded.split(";")) {
    // sig and exp are opaque metadata, never proof of origin.
    const match = /^(for|by|host|proto|sig|exp)=(.+)$/i.exec(part.trim());
    if (!match) return false;
    const key = match[1].toLowerCase();
    if (params.has(key)) return false;
    const value = match[2];
    if (key === "sig") {
      if (!/^[a-z0-9+/_-]+={0,2}$/i.test(value)) return false;
    } else if (key === "exp") {
      if (!/^\d+$/.test(value)) return false;
    } else if (!/^(?:"[a-z0-9.:[\]_-]+"|[a-z0-9.:[\]_-]+)$/i.test(value)) return false;
    params.set(key, value.replace(/^"|"$/g, ""));
  }
  return params.get("host") === host && params.get("proto") === "https";
}
