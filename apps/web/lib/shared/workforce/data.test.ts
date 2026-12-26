import { expect, it, vi } from "vitest";
import { withTenantDataScope } from "@/lib/platform/tenant-data";
import { readEditorCatalog, readWorkCatalog } from "./catalog-data";
import { friendlyDeleteError } from "@/lib/errors";
import { readMonth } from "./data";

function workspace(payroll = false) {
  const eq = vi.fn().mockReturnThis();
  const from = vi.fn((table: string) => ({
    select: vi.fn().mockReturnThis(),
    eq,
    gte: vi.fn().mockReturnThis(),
    lt: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    range: async () => ({ data: [{ id: table }], count: 1, error: null }),
  }));
  const db = withTenantDataScope({ from } as never, {
    factoryId: "one", actorUserId: "owner", modules: payroll ? ["employees", "payroll"] : ["employees"],
  });
  return { db, tables: () => from.mock.calls.map(([table]) => table).sort(), eq };
}

it("scopes a simple basic data screen to its own table and business", async () => {
  const { db, tables, eq } = workspace();
  const result = await readEditorCatalog(db, "departments");
  expect(tables()).toEqual(["workforce_departments"]);
  expect(result.departments).toEqual([{ id: "workforce_departments" }]);
  expect(result.indicators).toEqual([]);
  expect(eq).toHaveBeenCalledWith("factory_id", "one");
});

it("keeps the reference lists needed to edit indicators and report work", async () => {
  const { db, tables } = workspace();
  await readEditorCatalog(db, "indicators");
  expect(tables()).toEqual(["workforce_activities", "workforce_fields", "workforce_indicators", "workforce_performance_templates"]);
  const work = workspace();
  await readWorkCatalog(work.db);
  expect(work.tables()).toEqual([
    "workforce_activities", "workforce_fields", "workforce_template_fields",
    "workforce_templates", "workforce_type_activities", "workforce_units",
  ]);
});

it("only reads pay rules and adjustments for an authorized payroll month", async () => {
  const attendance = workspace();
  const month = await readMonth(attendance.db, "2026-12", "workforce");
  expect(attendance.tables()).toEqual(["workforce_employees", "workforce_shifts", "workforce_types"]);
  expect(month).toMatchObject({ rates: [], adjustments: [] });
  await expect(readMonth(attendance.db, "2026-12", "payroll")).rejects.toThrow("unavailable");
  const payroll = workspace(true);
  const records = await readMonth(payroll.db, "2026-12", "payroll");
  expect(records.rates).toEqual([{ id: "payroll_rates" }]);
  expect(records.adjustments).toEqual([{ id: "payroll_adjustments" }]);
  expect(payroll.eq).toHaveBeenCalledTimes(5);
});

it("scopes pay writes to the owner workspace and rejects attendance-only payroll operations", () => {
  const insert=vi.fn(), rpc=vi.fn();
  const db=withTenantDataScope({from:()=>({insert}),rpc} as never, {
    factoryId:"one",actorUserId:"owner",modules:["employees","payroll"],
  });
  for (const table of ["workforce_pay_types","payroll_overrides","payroll_periods"]) {
    db.from(table).insert({factory_id:"foreign",day:"2026-01-01"});
    expect(insert).toHaveBeenLastCalledWith({factory_id:"one",day:"2026-01-01"});
    expect(()=>workspace().db.from(table)).toThrow("unavailable");
  }
  expect(()=>workspace().db.rpc("payroll_review")).toThrow("unavailable");
  for (const code of ["23503","23001"]) expect(friendlyDeleteError({code,details:'still referenced from table "payroll_rates"'})).toContain("pay rules");
});
