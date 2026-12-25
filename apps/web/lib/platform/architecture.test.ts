import { expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { preProcessFile } from "typescript";
import { dirname, join, normalize } from "node:path/posix";
import { LIST_RESOURCE_KEYS } from "../list-resources";
import { resources } from "../list-resource-registry";
import { MOBILE_COMMAND_ROLES, MOBILE_DATA_RESOURCE_ROLES } from "./roles";
import { COMMAND_FLOW, DATA_FLOW } from "./user-feature-access";
import { workspaceAllows } from "./workspace-policy";
import { mobileProducts, products } from "./products";
import { searchAllowed } from "./search";
import { assertStorageAccess, withTenantDataScope } from "./tenant-data";
import { assertProduct, tableProducts } from "./resources";

const workspace = { factoryId: "one", slug: "one", modules: products };

it("enforces the payroll dependency on pages, data and saved searches", () => {
  const payrollOnly = { ...workspace, modules: ["payroll"] as const };
  const both = { ...workspace, modules: ["employees", "payroll"] as const };
  for (const key of ["payroll", "pay-rules"]) {
    expect(workspaceAllows(payrollOnly, key)).toBe(false);
    expect(workspaceAllows(both, key)).toBe(true);
  }
  for (const table of ["payroll_rates", "payroll_adjustments"]) {
    expect(() => assertProduct(payrollOnly.modules, tableProducts, table)).toThrow();
    expect(() => assertProduct(both.modules, tableProducts, table)).not.toThrow();
  }
  expect(searchAllowed(payrollOnly, "workforce.monthly")).toBe(false);
  expect(searchAllowed(both, "workforce.monthly")).toBe(true);
});

it("requires every list, search scope and mobile operation to declare a product", () => {
  for (const key of LIST_RESOURCE_KEYS) {
    if (key === "framework.search-state") continue;
    const mod = resources[key].moduleKey;
    expect(mod, key).toBeTruthy();
    expect(workspaceAllows(workspace, mod!), key).toBe(true);
    for (const product of products) {
      const limited = { ...workspace, modules: [product] };
      expect(searchAllowed(limited, key), key).toBe(workspaceAllows(limited, mod!));
    }
  }
  expect(searchAllowed(workspace, "unknown")).toBe(false);
  expect(Object.keys(COMMAND_FLOW).sort()).toEqual(Object.keys(MOBILE_COMMAND_ROLES).sort());
  expect(Object.keys(DATA_FLOW).sort()).toEqual(Object.keys(MOBILE_DATA_RESOURCE_ROLES).sort());
  for (const flow of [...Object.values(COMMAND_FLOW), ...Object.values(DATA_FLOW)]) {
    expect(products).toContain(mobileProducts[flow]);
  }
});

it("requires a matching authenticated tenant and product for file access", () => {
  const db = withTenantDataScope({} as never, { factoryId: "a", actorUserId: "owner", modules: ["auction"] });
  expect(() => assertStorageAccess(db, "a", "auction-documents")).not.toThrow();
  expect(() => assertStorageAccess(db, "a", "supplier-documents")).toThrow();
  expect(() => assertStorageAccess(db, "b", "auction-documents")).toThrow();
  expect(() => assertStorageAccess(db, "a", "new-bucket")).toThrow();
});

function inspectSources(dir: string, check: (path: string, code: string) => void) {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, item.name);
    if (item.isDirectory()) inspectSources(path, check);
    else if (/\.tsx?$/.test(path) && !path.includes(".test.")) check(path, readFileSync(path, "utf8"));
  }
}

it("keeps database clients and operator internals out of business pages and actions", () => {
  const violations: string[] = [];
  for (const dir of ["app/dashboard", "lib/modules"]) {
    inspectSources(dir, (path, code) => {
      if (/(?:from\s*|import\s*\(\s*|require\s*\(\s*)["'](?:postgres|@neondatabase\/serverless|@supabase\/supabase-js|.*\/(?:neon\/(?:server|owner-db|data-client)|db\/session|supabase\/(?:server|admin)|platform\/(?:subscriptions|session|businesses)))["']/.test(code)
        || /process\.env\.(?:NEON_DATABASE_URL|DATABASE_URL)/.test(code)) violations.push(path);
    });
  }
  expect(violations).toEqual([]);
});

it("keeps business modules independent and out of platform and framework imports", () => {
  const violations: string[] = [];
  for (const dir of ["lib/modules", "lib/platform", "lib/framework", "components"]) {
    inspectSources(dir, (path, code) => {
      const owner = path.startsWith("lib/modules/") ? path.split("/")[2] : undefined;
      for (const { fileName } of preProcessFile(code, true, true).importedFiles) {
        const target = fileName.startsWith(".") ? join(dirname(path), fileName) : normalize(fileName.replace(/^@\//, ""));
        if (target.startsWith("app/dashboard/") ||
            (target.startsWith("lib/modules/") && target.split("/")[2] !== owner)) {
          violations.push(path + " imports " + fileName);
        }
      }
    });
  }
  expect(violations).toEqual([]);
});
