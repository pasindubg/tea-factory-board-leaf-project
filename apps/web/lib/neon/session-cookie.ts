import "server-only";
import { createHash } from "node:crypto";

const SESSION_COOKIE = "__Secure-neon-auth.session_token";

export function sessionFromSetCookie(setCookie: string[]): string | null {
  for (const raw of setCookie) {
    const [pair] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq > 0 && pair.slice(0, eq).trim() === SESSION_COOKIE) return pair.slice(eq + 1).trim();
  }
  return null;
}

export function cookieForSession(session: string) {
  return `${SESSION_COOKIE}=${session}`;
}

export function mobileSessionProof(session: string) {
  return createHash("sha256").update(decodeURIComponent(session).split(".")[0]).digest("hex");
}
