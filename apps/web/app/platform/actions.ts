"use server";

import { cookies } from "next/headers";
import { manageBusiness, InputError } from "@/lib/platform/businesses";
import { redirect, unstable_rethrow } from "next/navigation";
import { signInWithPassword, signOut } from "@/lib/neon/auth";
import { sessionFromSetCookie, cookieForSession } from "@/lib/neon/session-cookie";
import { platformCookie, platformLoginAllowed, verifyOperator } from "@/lib/platform/session";
import { changeAutomationAccess, updateSubscription } from "@/lib/platform/subscriptions";

export async function login(form: FormData) {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = form.get("password");
  const failure = "/platform/login?failed=1";
  if (typeof password !== "string" || !password) redirect(failure);
  if (!await platformLoginAllowed(email)) {
    console.warn("[platform] Login precheck failed");
    redirect(failure);
  }
  const result = await signInWithPassword(email, password);
  const session = sessionFromSetCookie(result.setCookie);
  if (!session || result.error) {
    console.warn("[platform] Login failed", result.error ? "auth service rejected request" : "missing session cookie");
    redirect(failure);
  }
  let accepted = false;
  try {
    if (!await verifyOperator(session)) {
      console.warn("[platform] Operator session verification failed");
      redirect(failure);
    }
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

export async function changeAutomation(form: FormData) {
  const slug = await changeAutomationAccess(form);
  redirect("/platform?workspace=" + encodeURIComponent(slug) + "&saved=automation");
}

export async function changeModule(form: FormData) {
  await updateSubscription(form);
  redirect("/platform?workspace=" + encodeURIComponent(String(form.get("workspace"))) + "&saved=1");
}

export async function saveBusiness(_previous: string, form: FormData) {
  let slug: string;
  try {
    slug = await manageBusiness(form);
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof InputError) return error.message;
    if ((error as {code?: string}).code === "23505")
      return "That workspace code, email or username is already in use.";
    return "Could not save changes. Refresh the business and try again.";
  }
  redirect("/platform?workspace=" + encodeURIComponent(slug) + "&saved=" + form.get("action"));
}
