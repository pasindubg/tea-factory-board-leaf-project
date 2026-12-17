import { beforeEach, expect, it, vi } from "vitest";
import { withTenantDataScope } from "../tenant-data";

const gate = vi.hoisted(() => vi.fn());
vi.mock("../profile", () => ({ requireProfile: gate }));
import { saveUserAccess } from "@/app/dashboard/users/feature-access-actions";

const target = { id: "worker", factory_id: "factory-a", role: "manager", access_role_id: null,
  web_pages: null, mobile_flows: null, access_roles: null };
const updated = vi.fn();
beforeEach(() => {
  updated.mockClear();
  const client = {
    from(table: string) {
      const predicates = new Map<string, unknown>();
      let values: unknown;
      const query = {
        select: () => query,
        update: (data: unknown) => { values = data; return query; },
        eq: (key: string, value: unknown) => { predicates.set(key, value); return query; },
        is: (key: string, value: unknown) => query.eq(key, value),
        maybeSingle: () => {
          const match = table === "users" && [...predicates].every(([key, value]) => target[key as keyof typeof target] === value);
          if (match && values) updated(values);
          return Promise.resolve({ data: match ? target : null, error: null });
        },
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(resolve),
      };
      return query;
    },
  };
  gate.mockResolvedValue({ profile: { factory_id: "factory-a", workspace: { factoryId: "factory-a", slug: "factory-a", modules: ["production", "leaf-handling"] } }, supabase: withTenantDataScope(client as never, { factoryId: "factory-a", modules: ["leaf-handling", "production"], actorUserId: "owner" }) });
});
function selections() {
  const form = new FormData();
  form.set("webMode", "select");
  form.set("mobileMode", "select");
  form.append("mobile", "stock");
  return form;
}
it("saves an empty web selection and mobile stock access in one owner-authorized update", async () => {
  expect((await saveUserAccess("worker", selections())).ok).toBe(true);
  expect(gate).toHaveBeenCalledWith(["owner"]);
  expect(updated).toHaveBeenCalledWith({ web_pages: [], mobile_flows: ["stock"], factory_id: "factory-a" });
});
it("rejects unavailable web features and an out-of-factory user", async () => {
  const form = selections();
  form.set("web", "users");
  expect((await saveUserAccess("worker", form)).ok).toBe(false);
  const old = target.factory_id;
  try {
    target.factory_id = "factory-b";
    await expect(saveUserAccess("worker", selections())).rejects.toThrow("User is unavailable");
  } finally { target.factory_id = old; }
  expect(updated).not.toHaveBeenCalled();
});
