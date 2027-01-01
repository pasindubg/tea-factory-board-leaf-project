import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { workspaceAllows, parsePilotWorkspace, readWorkspace, workspaceMobileFlows } from "../workspace-policy";
import { MODULES, PAGE_DEFINITIONS } from "../roles";
import { requireModuleAccess, requirePageAccess, requirePagePermission } from "../profile";
import { deployedPrograms } from "../platform/automation-catalog";
import { visibleModules } from "@/lib/platform/visible-modules";

const actor = vi.hoisted(() => vi.fn());
vi.mock("@/lib/jobs/context", () => ({ currentJobActor: actor }));
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error("Redirect " + path); } }));

const a = { factoryId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", slug: "estate", modules: ["production"] };
const b = { factoryId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", slug: "factory", modules: ["leaf-handling"] };
const profile = { id: "actor", factory_id: a.factoryId, active: true, role: "owner", access_role_id: null };
const db = { rpc: async () => ({ data: { factory_id: a.factoryId, slug: a.slug, modules: a.modules }, error: null }), from: () => ({ select: async () => ({ data: [], error: null }) }) };
beforeEach(() => {
  vi.stubEnv("BLM_WORKSPACES", JSON.stringify([a, b]));
  vi.stubEnv("BLM_WORKSPACE_SLUG", undefined);
  actor.mockReturnValue({ profile, supabase: db });
});
afterEach(() => vi.unstubAllEnvs());

describe("workspace authorization", () => {
  it("uses only persisted grants and denies policy errors even with a matching pilot entry", async () => {
    const client = (data: unknown, error: unknown = null) => ({ rpc: vi.fn(async () => ({ data, error })) });
    const row = { factory_id: a.factoryId, slug: a.slug, modules: ["production", "accounts"] };
    const restricted = client(row);
    expect(await readWorkspace(restricted as never, profile)).toMatchObject({ modules: ["production"] });
    expect(restricted.rpc).toHaveBeenCalledWith("current_workspace_policy");
    expect(await readWorkspace(client({ ...row, modules: [] }) as never, profile)).toMatchObject({ modules: [] });
    expect(await readWorkspace(client(row, { code: "42501" }) as never, profile)).toBeNull();
    expect(await readWorkspace(client(null) as never, profile)).toBeNull();
    expect(await readWorkspace(client({ ...row, modules: ["unknown"] }) as never, profile)).toBeNull();
  });

  it("only offers a deployed program to the factory bound to its runner", () => {
    const entry = {factoryId: a.factoryId, key: "gltea-kumudu", label: "Kumudu sensors",
      login: "blm_run_" + a.factoryId.replaceAll("-", "") + "_gltea"};
    expect(deployedPrograms(JSON.stringify([entry]))).toEqual([entry]);
    expect(() => deployedPrograms(JSON.stringify([{...entry, factoryId:b.factoryId}]))).toThrow();
    expect(() => deployedPrograms(JSON.stringify([entry,entry]))).toThrow();
    expect(() => deployedPrograms(JSON.stringify([{...entry, url:"https://example.com"}]))).toThrow();
    expect(workspaceAllows({...a, modules:["production"]}, "scheduled-automations")).toBe(false);
    expect(workspaceAllows({...a, modules:["scheduled-automations"]}, "scheduled-automations")).toBe(true);
  });

  it("allows attendance setup independently of payroll", () => {
    for (const key of ["employee-types", "employee-type-rules"]) {
      expect(workspaceAllows({ ...a, modules: ["employees"] }, key)).toBe(true);
      expect(workspaceAllows({ ...a, modules: ["payroll"] }, key)).toBe(false);
    }
    expect(workspaceAllows({ ...a, modules: ["employees"] }, "payroll")).toBe(false);
  });

  it("keeps Overview available to workforce-only and unsubscribed business owners", async () => {
    vi.stubEnv("BLM_WORKSPACES", undefined);
    for (const modules of [["employees", "payroll"], ["employees"], []]) {
      const client = { ...db, rpc: async () => ({
        data: { factory_id: a.factoryId, slug: a.slug, modules },
        error: null,
      }) };
      actor.mockReturnValue({ profile, supabase: client });
      const { profile: account } = await requirePageAccess("overview");
      expect(workspaceAllows(account.workspace, "overview")).toBe(true);
      expect(workspaceAllows(account.workspace, "weighings")).toBe(false);
      const keys = (await visibleModules(client as never, account)).map(mod => mod.key);
      expect(keys[0]).toBe("overview");
      expect(keys).not.toContain("weighings");
      expect(keys.includes("payroll")).toBe(modules.includes("payroll"));
      expect(keys.includes("employees")).toBe(modules.includes("employees"));
    }
    expect(workspaceAllows(null, "overview")).toBe(false);
  });

  it("retains existing destinations when the database grants the original products", async () => {
    vi.stubEnv("BLM_WORKSPACES", undefined);
    const result = { ...db, rpc: async () => ({
      data: { factory_id: a.factoryId, slug: a.slug, modules: ["leaf-handling", "auction", "production", "accounts"] },
      error: null,
    }) };
    const workspace = await readWorkspace(result as never, profile);
    const newDestinations = new Set(MODULES.filter(mod => mod.entitlement === "employees" || mod.entitlement === "payroll" || mod.entitlement === "scheduled-automations").map(mod => mod.key));
    for (const mod of MODULES) expect(workspaceAllows(workspace, mod.key)).toBe(!newDestinations.has(mod.key));
    for (const page of PAGE_DEFINITIONS) expect(workspaceAllows(workspace, page.moduleKey)).toBe(!newDestinations.has(page.moduleKey));
    expect(workspaceAllows(workspace, "unknown")).toBe(false);
    vi.stubEnv("BLM_WORKSPACE_SLUG", b.slug);
    expect(await readWorkspace(result as never, profile)).toBeNull();
  });

  it("rejects missing, malformed or ambiguous configuration", () => {
    for (const raw of ["", "{", "null", "[]", [a, a], [a, { ...b, slug: a.slug }],
      [{ ...a, modules: ["typo"] }], [{ ...a, unexpected: true }]]) {
      expect(parsePilotWorkspace(a.factoryId, typeof raw === "string" ? raw : JSON.stringify(raw))).toBeNull();
    }
  });

  it("does not let a valid account from another workspace through a pinned deployment", async () => {
    vi.stubEnv("BLM_WORKSPACE_SLUG", b.slug);
    expect(await readWorkspace(db as never, profile)).toBeNull();
    expect(await readWorkspace(db as never, { ...profile, factory_id: b.factoryId })).toBeNull();
    expect(await readWorkspace(db as never, { ...profile, active: null })).toBeNull();
    await expect(requireModuleAccess("auction")).rejects.toThrow("Workspace unavailable");
  });

  it("applies the same ceiling to navigation, owner operations and shared actions", async () => {
    const keys = (await visibleModules(db as never, { ...profile, workspace: (await readWorkspace(db as never, profile))! })).map(m => m.key);
    expect(keys).toContain("users");
    expect(keys).toContain("stock-reports");
    expect(keys).toContain("overview");
    await expect(requirePagePermission("auction-sales", "delete")).rejects.toThrow("Redirect /dashboard");
    await expect(requireModuleAccess("auction", ["auction-sales"])).rejects.toThrow("Redirect");
    expect((await requireModuleAccess("stock-reports")).profile.id).toBe(profile.id);
  });

  it.each(["manager", "accountant", "supervisor"])("denies a disabled product to %s despite saved page access", async role => {
    actor.mockReturnValue({ profile: { ...profile, role, web_pages: ["suppliers", "stock-reports"] }, supabase: db });
    await expect(requireModuleAccess("suppliers")).rejects.toThrow("Redirect /dashboard/stock-reports");
  });

  it("intersects mobile assignments with products without adding role capabilities", () => {
    const production = parsePilotWorkspace(a.factoryId, JSON.stringify([a, b]))!;
    const leaf = parsePilotWorkspace(b.factoryId, JSON.stringify([a, b]))!;
    expect(workspaceMobileFlows(production, "driver", ["stock", "registration"])).toEqual(["stock"]);
    expect(workspaceMobileFlows(leaf, "driver", ["stock", "registration"])).toEqual(["registration"]);
    expect(workspaceMobileFlows(production, "stock_taker", [])).toEqual([]);
    expect(workspaceMobileFlows(leaf, "stock_taker")).toEqual([]);
    expect(workspaceMobileFlows(leaf, "supplier", ["registration"])).toEqual([]);
  });
});
