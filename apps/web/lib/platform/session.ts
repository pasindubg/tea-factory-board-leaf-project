import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../neon/auth";
import { ownerDb } from "../neon/owner-db";
import { cookieForSession } from "../neon/session-cookie";

export const platformCookie = process.env.NODE_ENV === "production" ? "__Host-blm-platform" : "blm-platform";

// The direct Host remains authoritative. Vercel can add a single RFC 7239
// hop. Accept it only when it confirms the configured HTTPS origin.
export function matchesPlatformHost(h: Pick<Headers, "get">) {
  const host = h.get("host");
  const proxyHost = h.get("x-forwarded-host");
  if (!host || host !== process.env.BLM_PLATFORM_HOST || (proxyHost !== null && proxyHost !== host)) return false;
  const forwarded = h.get("forwarded");
  if (forwarded === null) return true;
  if (process.env.VERCEL !== "1" || proxyHost !== host || h.get("x-forwarded-proto") !== "https"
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

export async function platformHost() {
  return matchesPlatformHost(await headers());
}

export function operatorMatches(user: { id: string; email: string }) {
  return !!process.env.BLM_PLATFORM_USER_ID && user.id === process.env.BLM_PLATFORM_USER_ID &&
    !!user.email;
}

export async function platformLoginAllowed(email: string) {
  const id = process.env.BLM_PLATFORM_USER_ID;
  if (!id || !email) return false;
  if (!await platformHost()) {
    console.warn("[platform] Login rejected by host check");
    return false;
  }
  const [match] = await ownerDb()`select id from neon_auth."user" where id = ${id}
    and lower(email) = ${email} and banned is not true`;
  return !!match;
}

export async function verifyOperator(value: string) {
  if (!value || !(await platformHost())) return null;
  const { session, error } = await getSession(cookieForSession(value));
  if (error || !session || !operatorMatches(session.user)) return null;
  // Check the live session, including its absolute age, even on cookie cache hits.
  const [row] = await ownerDb()`select s.id from neon_auth.session s
    join neon_auth."user" u on u.id = s."userId"
    where s.id = ${session.session.id} and u.id = ${session.user.id}
      and u.banned is not true and lower(u.email) = ${session.user.email.toLowerCase()}
      and s."expiresAt" > now() and s."createdAt" > now() - interval '15 minutes'
      and not exists (select from public.users where id = u.id or lower(email) = lower(u.email))`;
  return row ? session.user.id : null;
}

export async function requireOperator() {
  const id = await verifyOperator((await cookies()).get(platformCookie)?.value ?? "");
  if (!id) redirect("/platform/login");
  return id;
}
