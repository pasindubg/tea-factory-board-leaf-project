import { MODULE_GROUP_ORDER, type ModuleDef, type ModuleGroup } from "@/lib/roles";

export const SECTIONS_PATH = "/dashboard/sections";

// Users assigned specific pages can be denied Overview. Linking them back to
// /dashboard would send them straight to their first permitted page again.
export function navigationHome(items: readonly ModuleDef[]) {
  return items.find(item => item.key === "overview") ?? { href: SECTIONS_PATH, label: "All sections" };
}

export function visibleSections(items: readonly ModuleDef[]) {
  return MODULE_GROUP_ORDER.flatMap(group => {
    const modules = items.filter(item => item.group === group);
    return modules.length ? [{ group, modules, href: `${SECTIONS_PATH}/${sectionSlugForGroup(group)}` }] : [];
  });
}

const SECTION_SLUGS: Record<ModuleGroup, string> = {
  "Employee Management":"employee-management",
  "Time & Attendance":"time-attendance",
  "Performance Analysis":"performance-analysis",
  "Payroll Management":"payroll-management",
  "Basic Data": "basic-data",
  "Leaf Handling": "leaf-handling",
  "Sales Handling": "sales-handling",
  "Dispatch Handling": "dispatch-handling",
  "Index Cycle Management": "index-cycle-management",
  "User Handling": "user-handling",
  "BLM Cloud": "blm-cloud",
};

export function sectionSlugForGroup(group: ModuleGroup) {
  return SECTION_SLUGS[group];
}

export function groupForSectionSlug(slug: string | null | undefined): ModuleGroup | null {
  return (Object.entries(SECTION_SLUGS).find(([, value]) => value === slug)?.[0] as ModuleGroup | undefined) ?? null;
}
