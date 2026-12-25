import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { LeafHandlingOverview } from "./overview";

vi.mock("./intake-chart", () => ({ IntakeChart: () => null }));
vi.mock("./dashboard-lists", () => ({
  CollectorIntakeList: ({ rows }: { rows: { id: string; kg: number }[] }) =>
    rows.map(row => `${row.id}=${row.kg}`).join(","),
  RecentWeighingsList: () => null,
}));
vi.mock("@/lib/framework/lists/list-search-state", () => ({
  applyServerListSearch: (_db: unknown, _profile: unknown, _scope: string, rows: unknown[]) => rows,
}));

beforeEach(() => { vi.stubGlobal("React", React); });
afterEach(() => { vi.unstubAllGlobals(); });

async function renderIntake(error: string | null) {
  const today = {
    data: [
      { collector_id: "a", collectors: { name: "Sam" }, weight_kg: 12 },
      { collector_id: "b", collectors: { name: "Sam" }, weight_kg: 7 },
      { collector_id: "a", collectors: { name: "Sam" }, weight_kg: 3 },
    ], error,
  };
  const empty = { data: [], error: null };
  const from = vi.fn(() => ({
    select: (fields: string) => ({
      gte: () => ({ lt: async () => fields.includes("collector_id") ? today : empty }),
      order: () => ({ limit: async () => empty }),
    }),
  }));
  const element = await LeafHandlingOverview({ supabase: { from }, profile: {}, showCustomerCount: false } as never);
  expect(from).not.toHaveBeenCalledWith("suppliers");
  return renderToStaticMarkup(element);
}

it("keeps same-name collectors separate and sums repeated weighings by ID", async () => {
  const html = await renderIntake(null);
  expect(html).toContain("a=15,b=7");
  expect(html).toContain("22.00");
  expect(html).not.toContain("Active customers");
});

it("shows an unavailable summary instead of zero intake after a query failure", async () => {
  const html = await renderIntake("failure");
  expect(html).toContain('role="alert"');
  expect(html).not.toContain("Weighings today");
});
