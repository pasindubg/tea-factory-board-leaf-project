/**
 * One-time offline administration, never part of a build or web route.
 * Password comes only from the private terminal prompt in activate-platform.sh.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import postgres from "postgres";
import { hashPassword } from "../lib/neon/password";

class ActivationError extends Error {}

async function activate() {
  const url = process.env.NEON_DATABASE_URL;
  const userId = process.env.BLM_PLATFORM_USER_ID;
  const [host, email] = process.argv.slice(2);
  if (!url || !userId || !email || new URL(url).hostname !== host || !host.endsWith(".neon.tech")) {
    throw new ActivationError("Confirm the exact Neon host, platform identity and email.");
  }
  const password = readFileSync(0, "utf8");
  if (password.length < 16 || password.length > 128 || !password.trim()) throw new ActivationError("Use 16–128 characters.");
  const db = postgres(url, { max: 1, prepare: false, connect_timeout: 10 });
  try {
    await db.begin(async tx => {
      const [user] = await tx`select id from neon_auth."user" u
        where id = ${userId} and lower(email) = ${email.toLowerCase()} and banned is not true
        and not exists (select from public.users where id = u.id or lower(email) = lower(u.email))
        and not exists (select from neon_auth.account where "userId" = u.id)
        for update`;
      if (!user) throw new ActivationError("This identity is unavailable or has already been activated.");
      await tx`insert into neon_auth.account(id,"accountId","providerId","userId",password,"createdAt","updatedAt")
        values (${randomUUID()},${user.id},'credential',${user.id},${hashPassword(password)},now(),now())`;
    });
  } finally { await db.end(); }
}
activate().then(() => console.log("Platform password initialized.")).catch((error: unknown) => {
  // Driver errors can contain credentials or query parameters. Only print known messages and codes.
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  const hints: Record<string, string> = {
    ENOTFOUND: "DNS could not resolve the Neon hostname. Check your network and DNS.",
    EAI_AGAIN: "DNS lookup failed temporarily. Retry on a working network.",
    CONNECT_TIMEOUT: "Neon connection timed out. Check outbound TCP port 5432.",
    ETIMEDOUT: "Neon connection timed out. Check outbound TCP port 5432.",
    ECONNREFUSED: "The database refused the connection. Check the endpoint and port.",
    "28P01": "Neon rejected the database credentials. Check NEON_DATABASE_URL.",
    "42501": "The configured database role lacks permission for this operation.",
    "23505": "A conflicting account already exists. Activation cannot reset credentials.",
  };
  const message = error instanceof ActivationError ? error.message :
    Object.hasOwn(hints, code) ? hints[code] : "Check the Neon connection and account configuration.";
  const label = /^[A-Z0-9_]{3,40}$/.test(code) ? ` (${code})` : "";
  console.error(`Activation failed${label}. ${message}`);
  process.exitCode = 1;
});
