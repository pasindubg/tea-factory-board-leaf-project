import { ALL_WEB_ROLES, MODULES, PAGE_DEFINITIONS, type Role } from "./roles";

export const MOBILE_FLOWS = [
  { key: "handovers", label: "Driver handovers", home: "/(driver)/home", roles: ["driver"] },
  { key: "registration", label: "Supplier registration", home: "/(field)/lines", roles: ["driver", "field_officer"] },
  { key: "requests", label: "Supplier requests", home: "/(supplier)/home", roles: ["supplier"] },
  { key: "messages", label: "Supplier messages", home: "/(supplier)/messages", roles: ["supplier"] },
  { key: "intake", label: "Collector intake and records", home: "/(app)/home", roles: ["collector"] },
  { key: "stock", label: "Record tea stock", home: "/(stock)/home", roles: ["stock_taker"] },
] as const;

export type MobileFlow = typeof MOBILE_FLOWS[number]["key"];
export function availableMobileFlows(role: Role) {
  return MOBILE_FLOWS.filter(flow => flow.key === "stock" || flow.roles.some(r => r === role));
}
export function mobileFlowsFor(role: Role, configured?: readonly string[] | null) {
  return availableMobileFlows(role).filter(flow => configured == null
    ? flow.roles.some(r => r === role) : configured.includes(flow.key));
}

// A workflow includes its record detail, create and edit routes. The owner
// selects destinations that can actually be opened without a record ID.
export function webFlowForPage(key: string) {
  if (key === "auction-invoice-new") return "auction-dispatch-detail";
  return PAGE_DEFINITIONS.find(page => page.key === key)?.moduleKey ?? key;
}
export function availableWebFlows(role: Role) {
  return [
    ...MODULES.filter(mod => mod.roles.includes(role)).map(({ key, label, href }) => ({ key, label, href })),
    ...(ALL_WEB_ROLES.includes(role) ? [{ key: "personal-settings", label: "My settings", href: "/dashboard/settings" }] : []),
  ];
}

export const DATA_FLOW = {
  "stock.grades": "stock", "driver.handovers": "handovers",
  "supplier.home": "requests", "supplier.request-type": "requests", "supplier.requests": "requests",
  "supplier.messages": "messages", "collector.suppliers": "intake", "collector.weighings": "intake",
} as const;
export const COMMAND_FLOW = {
  "stock.report.create": "stock", "driver.handover": "handovers", "supplier.request.create": "requests",
  "supplier.request.acknowledge": "requests", "supplier.messages.read": "messages", "collector.weighing.create": "intake",
} as const;
