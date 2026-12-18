"use server";

import { workspaceHost } from "@/lib/workspace-host";
import { createNeonClient } from "@/lib/neon/data-client";
import { readWorkspace } from "@/lib/workspace-policy";
import { cookies, headers } from "next/headers";
import { signInWithPassword, signOut, getAccessToken } from "@/lib/neon/auth";
import { resolveLoginEmail } from "@/lib/neon/owner-db";
import { dataBackend } from "@/lib/db/session";

export type LoginResult = { ok: true } | { ok: false; error: string };

const GENERIC_FAILURE = "Incorrect username or password.";

export async function signInWithUsername(username: string, password: string): Promise<LoginResult> {
  if (dataBackend() !== "neon") {
    return { ok: false, error: "Username sign-in through this action requires the Neon backend." };
  }

  const clean = username.trim().toLowerCase();
  if (!clean || !password) return { ok: false, error: GENERIC_FAILURE };

  const host = workspaceHost(await headers());
  if (!host) return { ok: false, error: GENERIC_FAILURE };
  let account;
  try {
    account = await resolveLoginEmail(clean, host.slug);
  } catch (err) {
    console.error("[login] username lookup failed:", err);
    return { ok: false, error: "Could not reach the sign-in service. Please retry." };
  }
  if (!account) return { ok: false, error: GENERIC_FAILURE };

  const { user, error, setCookie } = await signInWithPassword(account.email, password);
  if (error || !user) return { ok: false, error: GENERIC_FAILURE };

  const cookie = setCookie.map(raw => raw.split(";")[0]).join("; ");
  let verified = false;
  try {
    const { token } = await getAccessToken(cookie);
    if (!token || user.id !== account.id) return { ok: false, error: GENERIC_FAILURE };
    const db = createNeonClient({ accessToken: token });
    const identity = await db.rpc("request_uid");
    const factory = await db.rpc("current_factory_id");
    if (identity.error || identity.data !== user.id || factory.error || !factory.data) return { ok: false, error: GENERIC_FAILURE };
    const workspace = await readWorkspace(db, { id: user.id, factory_id: factory.data, active: true });
    if (!workspace || workspace.slug !== account.slug) return { ok: false, error: GENERIC_FAILURE };
    verified = true;
  } finally {
    if (!verified) await signOut(cookie).catch(() => {});
  }
  const store = await cookies();
  for (const raw of setCookie) {
    const [pair, ...attrs] = raw.split(";");
    const eq = pair.indexOf("=");
    if (eq <= 0) continue;
    const name = pair.slice(0, eq).trim();
    const maxAge = attrs
      .map((a) => a.trim().match(/^Max-Age=(\d+)$/i))
      .find(Boolean)?.[1];
    store.set(name, pair.slice(eq + 1).trim(), {
      httpOnly: true,
      secure: /^__(Secure|Host)-/.test(name) || process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      ...(maxAge ? { maxAge: Number(maxAge) } : {}),
    });
  }

  return { ok: true };
}
