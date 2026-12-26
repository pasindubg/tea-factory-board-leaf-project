import { forwardingMatchesHost } from "./request-host";
import "server-only";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession } from "../neon/auth";
import { ownerDb } from "../neon/owner-db";
import { cookieForSession } from "../neon/session-cookie";

export const platformCookie = process.env.NODE_ENV === "production" ? "__Host-blm-platform" : "blm-platform";

export function matchesPlatformHost(h: Pick<Headers, "get">) {
  const host = h.get("host");
  return !!host && host === process.env.BLM_PLATFORM_HOST && forwardingMatchesHost(h, host);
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
