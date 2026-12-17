"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { signInWithPassword, signOut } from "@/lib/neon/auth";
import { sessionFromSetCookie, cookieForSession } from "@/lib/neon/session-cookie";
import { platformCookie, platformLoginAllowed, verifyOperator } from "@/lib/platform/session";
import { updateSubscription } from "@/lib/platform/subscriptions";

export async function login(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = form.get("password");
  const failure = "/platform/login?failed=1";
  if (!await platformLoginAllowed(email)
    || typeof password !== "string" || !password || !process.env.BLM_PLATFORM_USER_ID) redirect(failure);
  const result = await signInWithPassword(email, password);
  const session = sessionFromSetCookie(result.setCookie);
  if (!session || result.error) redirect(failure);
  let accepted = false;
  try {
    if (!await verifyOperator(session)) redirect(failure);
    (await cookies()).set(platformCookie, session, {
      path: "/", secure: process.env.NODE_ENV === "production", httpOnly: true, sameSite: "strict", maxAge: 900,
    });
    accepted = true;
  } finally {
    if (!accepted) await signOut(cookieForSession(session)).catch(() => {});
  }
  redirect("/platform");
}

export async function logout() {
  const store = await cookies();
  const session = store.get(platformCookie)?.value;
  store.delete(platformCookie);
  if (session) await signOut(cookieForSession(session));
  redirect("/platform/login");
}

export async function changeModule(form: FormData) {
  await updateSubscription(form);
  redirect("/platform?workspace=" + encodeURIComponent(String(form.get("workspace"))) + "&saved=1");
}
