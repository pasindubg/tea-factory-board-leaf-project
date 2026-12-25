import { afterEach, expect, it, vi } from "vitest";
import { moduleChange, products, mobileProducts } from "./products";
import { operatorMatches, verifyOperator } from "./session";
import { MOBILE_FLOWS } from "./user-feature-access";
import { MODULES } from "./roles";

const mock = vi.hoisted(() => ({ session: vi.fn(), db: vi.fn() }));
vi.mock("../neon/auth", () => ({ getSession: mock.session }));
vi.mock("../neon/owner-db", () => ({ ownerDb: () => mock.db }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ host: "platform.test" }) }));
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it("covers every mobile flow and web product", () => {
  for (const flow of MOBILE_FLOWS) expect(products).toContain(mobileProducts[flow.key]);
  for (const page of MODULES) expect(["core", ...products]).toContain(page.entitlement);
  expect(products).not.toContain("core");
  expect(MODULES.filter(mod => mod.entitlement === "core").map(mod => mod.key))
    .toEqual(["overview", "users", "roles", "user-devices"]);
});

it("never accepts a table, role or client factory as a grant", () => {
  const form = new FormData();
  form.set("workspace", "estate"); form.set("action", "disable"); form.set("product", "auction");
  form.set("factory_id", "other");
  expect(moduleChange(form)).toEqual({ slug: "estate", product: "auction", enable: false });
  for (const key of ["owner", "users", "constructor", "all"]) {
    form.set("product", key);
    expect(() => moduleChange(form)).toThrow();
  }
});

it("requires an exact live operator identity independent of tenant ownership", async () => {
  const user = { id: "operator", email: "operator@example.test" };
  vi.stubEnv("BLM_PLATFORM_HOST", "platform.test");
  vi.stubEnv("BLM_PLATFORM_USER_ID", user.id);
  expect(operatorMatches({ ...user, id: "owner" })).toBe(false);
  expect(operatorMatches({ ...user, email: "" })).toBe(false);
  mock.session.mockResolvedValue({ session: { user, session: { id: "session" } } });
  mock.db.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: "session" }]);
  expect(await verifyOperator("test")).toBeNull();
  expect(await verifyOperator("test")).toBe(user.id);
  vi.stubEnv("BLM_PLATFORM_HOST", "different.test");
  expect(await verifyOperator("test")).toBeNull();
});
