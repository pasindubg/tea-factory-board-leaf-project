"use server";

import { revalidatePath } from "next/cache";
import { friendlyError } from "@/lib/errors";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import type { ListInvalidation } from "@/lib/list-resources";
import { requireProfile } from "@/lib/profile";
import { type Role } from "@/lib/roles";
import { createAuthUser, deleteAuthUser, setAuthBanned, setAuthPassword } from "@/lib/db/auth-admin";
import { deleteTenantRow } from "@/lib/tenant-data";

// Tenant records always use the signed-in, factory-scoped client. The auth
// admin functions are deliberately limited to login-account operations.
const COLLECTORS_INVALIDATION: ListInvalidation = {
  kind: "exact",
  resource: { key: "leaf.collectors" },
};

function requiredUserError() {
  return { ok: false, error: "Choose a user first." } satisfies ListMutationResult;
}

function selfManagementError(action: string) {
  return {
    ok: false,
    error: `You can't ${action} your own account here.`,
  } satisfies ListMutationResult;
}

async function selectedAccessRole(
  supabase: Awaited<ReturnType<typeof requireProfile>>["supabase"],
  roleId: string,
) {
  const { data, error } = await supabase
    .from("access_roles")
    .select("id, name, base_role, active")
    .eq("id", roleId)
    .maybeSingle();
  if (error) return { role: null, error: friendlyError(error) };
  if (!data || data.active === false) return { role: null, error: "Choose an active factory role." };
  return { role: data as { id: string; name: string; base_role: Role; active: boolean }, error: null };
}

export async function createUser(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireProfile(["owner"]);

  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const phone = String(formData.get("phone") ?? "").trim() || null;
  const accessRoleId = String(formData.get("access_role_id") ?? "");
  const username = String(formData.get("username") ?? "").trim().toLowerCase() || null;
  const password = String(formData.get("password") ?? "").trim() || null;

  if (!name || !email || !accessRoleId) {
    return { ok: false, error: "Name, email, and a valid role are required." };
  }
  if (!username || !password) {
    return { ok: false, error: "A username and password are required." };
  }

  const selectedRole = await selectedAccessRole(supabase, accessRoleId);
  if (!selectedRole.role) return { ok: false, error: selectedRole.error ?? "Choose a valid role." };
  const role = selectedRole.role.base_role;

  if (role === "collector" && !profile.workspace.modules.includes("leaf-handling")) {
    return { ok: false, error: "Collector accounts require the leaf handling module." };
  }
  const created = await createAuthUser({ email, name, password });
  if (created.error || !created.id) {
    return {
      ok: false,
      error: created.code === "email_exists"
        ? "An account with this email already exists."
        : friendlyError(created.error),
    };
  }

  const authId = created.id;
  const { error: insertError } = await supabase.from("users").insert({
    id: authId,
    factory_id: profile.factory_id,
    name,
    email,
    phone,
    role,
    access_role_id: selectedRole.role.id,
    username,
  });
  if (insertError) {
    const { error: rollbackError, code: rollbackCode } = await deleteAuthUser(authId);
    if (rollbackError && rollbackCode !== "user_not_found") {
      return {
        ok: false,
        error: "Account setup failed, and its temporary login could not be cleaned up. Contact support before retrying.",
      };
    }
    return { ok: false, error: friendlyError(insertError) };
  }

  if (role === "collector") {
    const { error: collectorError } = await supabase.from("collectors").insert({
      factory_id: profile.factory_id,
      user_id: authId,
      name,
      phone,
    });
    if (collectorError) {
      revalidatePath("/dashboard/users");
      revalidatePath("/dashboard/user-handling/users");
      return {
        ok: true,
        notice: `User created, but their collector record failed (${friendlyError(collectorError)}). Create and link one on the Collectors page.`,
        invalidate: [COLLECTORS_INVALIDATION],
      };
    }
  }

  revalidatePath("/dashboard/users");
  revalidatePath("/dashboard/user-handling/users");
  if (role === "collector") revalidatePath("/dashboard/collectors");
  return {
    ok: true,
    notice: `${name} can now sign in with ${email}.`,
    ...(role === "collector" ? { invalidate: [COLLECTORS_INVALIDATION] } : {}),
  };
}

export async function setUserActive(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireProfile(["owner"]);

  const userId = String(formData.get("user_id") ?? "");
  const nextActive = String(formData.get("next_active") ?? "") === "true";
  if (!userId) return requiredUserError();
  if (userId === profile.id) return selfManagementError("change");

  const { data: updated, error } = await supabase
    .from("users")
    .update({ active: nextActive })
    .eq("id", userId)
    .eq("factory_id", profile.factory_id)
    .select("id, name")
    .maybeSingle();
  if (error) return { ok: false, error: friendlyError(error) };
  if (!updated) return { ok: false, error: "User not found in this factory." };

  const { error: banError } = await setAuthBanned(userId, !nextActive);

  revalidatePath("/dashboard/users");
  revalidatePath("/dashboard/user-handling/users");
  if (banError) {
    return {
      ok: true,
      notice: `${updated.name} was ${nextActive ? "reactivated" : "deactivated"} in the app, but the login update failed: ${friendlyError(banError)}`,
    };
  }

  return {
    ok: true,
    notice: `${updated.name} ${nextActive ? "reactivated" : "deactivated"}.`,
  };
}

export async function removeUser(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireProfile(["owner"]);

  const userId = String(formData.get("user_id") ?? "");
  if (!userId) return requiredUserError();
  if (userId === profile.id) return selfManagementError("remove");

  const { data: target, error: targetError } = await supabase
    .from("users")
    .select("id, name, role")
    .eq("id", userId)
    .eq("factory_id", profile.factory_id)
    .maybeSingle();
  if (targetError) return { ok: false, error: friendlyError(targetError) };
  if (!target) return { ok: false, error: "User not found in this factory." };

  // PostgreSQL owns dependent-row behavior. Nullable actor/collector links use
  // ON DELETE SET NULL, while restrictive relationships return a friendly
  // dependent-record error from the shared tenant delete helper.
  const { error: deleteError } = await deleteTenantRow(supabase, "users", userId);
  if (deleteError) return { ok: false, error: deleteError };

  const { error: authError, code: authCode } = await deleteAuthUser(userId);
  const invalidateCollectors = target.role === "collector";

  revalidatePath("/dashboard/users");
  revalidatePath("/dashboard/user-handling/users");
  if (invalidateCollectors) revalidatePath("/dashboard/collectors");

  if (authError && authCode !== "user_not_found") {
    return {
      ok: true,
      notice: `The user profile was removed, but the login could not be deleted: ${friendlyError(authError)}`,
      ...(invalidateCollectors ? { invalidate: [COLLECTORS_INVALIDATION] } : {}),
    };
  }

  return {
    ok: true,
    notice: `${target.name} removed. Their historical records were kept.`,
    ...(invalidateCollectors ? { invalidate: [COLLECTORS_INVALIDATION] } : {}),
  };
}

export async function resetUserPassword(formData: FormData): Promise<ListMutationResult> {
  const { supabase, profile } = await requireProfile(["owner"]);

  const userId = String(formData.get("user_id") ?? "");
  const username = String(formData.get("username") ?? "").trim().toLowerCase() || null;
  const password = String(formData.get("password") ?? "").trim() || null;

  if (!userId) return requiredUserError();
  if (userId === profile.id) return selfManagementError("change credentials for");
  if (!username || !password) {
    return { ok: false, error: "A username and password are required." };
  }

  const { data: updated, error: profileError } = await supabase
    .from("users")
    .update({ username })
    .eq("id", userId)
    .eq("factory_id", profile.factory_id)
    .select("id, name")
    .maybeSingle();
  if (profileError) return { ok: false, error: friendlyError(profileError) };
  if (!updated) return { ok: false, error: "User not found in this factory." };

  if (password) {
    const { error: passwordError } = await setAuthPassword(userId, password);
    if (passwordError) {
      revalidatePath("/dashboard/users");
      revalidatePath("/dashboard/user-handling/users");
      return {
        ok: true,
        notice: `The username was saved, but the password update failed: ${friendlyError(passwordError)}`,
      };
    }
  }

  revalidatePath("/dashboard/users");
  revalidatePath("/dashboard/user-handling/users");
  return { ok: true, notice: `Credentials updated for ${updated.name}.` };
}
