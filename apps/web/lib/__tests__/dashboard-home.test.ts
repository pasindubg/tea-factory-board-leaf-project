import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DashboardPage from "@/app/dashboard/page";
import SectionsPage from "@/app/dashboard/sections/page";
import SectionPage from "@/app/dashboard/sections/[section]/page";
import { navigationHome } from "@/app/dashboard/section-routes";
import { visibleModules } from "@/lib/platform/visible-modules";
import { requireProfile } from "@/lib/profile";
import { ALL_WEB_ROLES, type Entitlement } from "@/lib/roles";

const actor = vi.hoisted(() => vi.fn());
vi.mock("@/lib/jobs/context", () => ({ currentJobActor: actor }));
vi.mock("next/navigation", () => ({
  redirect(path: string) { throw new Error("Redirect " + path); },
  notFound() { throw new Error("Not found"); },
}));
vi.mock("@/lib/modules/leaf-handling/overview", () => ({
  LeafHandlingOverview: ({ showCustomerCount }: { showCustomerCount: boolean }) =>
    showCustomerCount ? "Intake with customers" : "Intake only",
}));

function signIn(modules: Entitlement[], webPages?: string[]) {
  const profile = {
    id: "actor", factory_id: "tenant", active: true, role: webPages ? "manager" : "owner",
    access_role_id: null, web_pages: webPages,
  };
  const supabase = {
    rpc: async () => ({ data: { factory_id: profile.factory_id, slug: "tenant", modules } }),
    from: () => ({ select: async () => ({ data: [], error: null }) }),
  };
  actor.mockReturnValue({ profile, supabase });
}

async function homeLink() {
  const { supabase, profile } = await requireProfile(ALL_WEB_ROLES);
  return navigationHome(await visibleModules(supabase, profile));
}

beforeEach(() => {
  vi.stubGlobal("React", React);
  vi.stubEnv("BLM_WORKSPACE_SLUG", undefined);
  vi.stubEnv("BLM_WORKSPACES", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("returns the Payroll owner to an Overview with only their workspace sections", async () => {
  signIn(["employees", "payroll"]);
  expect(await homeLink()).toMatchObject({ label: "Overview", href: "/dashboard" });
  const html = renderToStaticMarkup(await DashboardPage());
  expect(html).toContain("Overview");
  expect(html).toContain("/dashboard/sections/employee-management");
  expect(html).toContain("/dashboard/sections/payroll-management");
  expect(html).not.toContain("Intake");
  expect(html).not.toContain("leaf-handling");
  const section = await SectionPage({ params: Promise.resolve({ section: "payroll-management" }) });
  expect(renderToStaticMarkup(section)).toContain('href="/dashboard/payroll"');
});

it("allows switching between assigned sections even when Overview is denied", async () => {
  signIn(["production", "leaf-handling"], ["stock-reports", "weighings"]);
  await expect(DashboardPage()).rejects.toThrow("Redirect /dashboard/stock-reports");
  expect(await homeLink()).toMatchObject({ label: "All sections", href: "/dashboard/sections" });
  const html = renderToStaticMarkup(await SectionsPage());
  expect(html).toContain("/dashboard/sections/dispatch-handling");
  expect(html).toContain("/dashboard/sections/leaf-handling");
  expect(html).not.toContain("user-handling");
  await expect(SectionPage({ params: Promise.resolve({ section: "payroll-management" }) })).rejects.toThrow("Not found");
});

it("requires the applicable page permissions before rendering intake or customer totals", async () => {
  signIn(["leaf-handling"], ["overview"]);
  const limited = renderToStaticMarkup(await DashboardPage());
  expect(limited).toContain("No sections");
  expect(limited).not.toContain("Intake");
  signIn(["leaf-handling"], ["overview", "weighings"]);
  expect(renderToStaticMarkup(await DashboardPage())).toContain("Intake only");
  signIn(["leaf-handling"]);
  expect(renderToStaticMarkup(await DashboardPage())).toContain("Intake with customers");
});
