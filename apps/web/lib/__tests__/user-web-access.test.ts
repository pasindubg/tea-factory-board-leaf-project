import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ actor: vi.fn() }));
vi.mock("@/lib/jobs/context", () => ({ currentJobActor: mocks.actor }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("Redirect " + path); } }));
import { requirePageAccess, requireModuleAccess } from "../profile";
import { getUserAccessOptions } from "@/app/dashboard/users/feature-access-actions";

const from = vi.fn();
function account(role: string, web_pages: string[] | null) {
  mocks.actor.mockReturnValue({ profile: { id: "actor", factory_id: "factory", role, active: true, access_role_id: null, web_pages },
    supabase: { from, rpc: async () => ({ data: { factory_id: "factory", slug: "factory", modules: ["production", "leaf-handling"] } }) } });
}
beforeEach(() => {
  from.mockReset().mockImplementation(() => ({ select: () => Promise.resolve({ data: [], error: null }) }));
});

describe("individual web page gates", () => {
  it("opens the single selected page and redirects a direct visit to another page", async () => {
    account("manager", ["stock-reports"]);
    expect((await requirePageAccess("stock-reports")).profile.id).toBe("actor");
    await expect(requirePageAccess("overview")).rejects.toThrow("Redirect /dashboard/stock-reports");
    await expect(requirePageAccess("weighings")).rejects.toThrow("Redirect /dashboard/stock-reports");
    await expect(requireModuleAccess("auction", ["auction-documents"])).rejects.toThrow("Redirect /dashboard/stock-reports");
  });
  it("handles an empty selection without redirecting back to a blocked page", async () => {
    account("manager", []);
    await expect(requirePageAccess("personal-settings")).rejects.toThrow("Redirect /no-web-access");
  });
  it("preserves owner administration access and rejects non-owner requests to the access editor", async () => {
    account("owner", []);
    expect((await requirePageAccess("user-handling-users")).profile.role).toBe("owner");
    account("manager", ["stock-reports", "users"]);
    await expect(getUserAccessOptions("target")).rejects.toThrow("Redirect /dashboard/stock-reports");
    expect(from).not.toHaveBeenCalledWith("users");
  });
});
