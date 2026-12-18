import type { Entitlement } from "./roles";
import type { MobileFlow } from "./user-feature-access";

export const productCatalog = {
  "leaf-handling": { name: "Leaf handling", detail: "Intake, suppliers, payments and field operations" },
  auction: { name: "Auction", detail: "Sales, invoices, dispatches and settlements" },
  production: { name: "Production", detail: "Stock recording and reports" },
  accounts: { name: "Accounts", detail: "Reserved for future accounting features" },
} satisfies Record<Entitlement, { name: string; detail: string }>;

export const products = Object.keys(productCatalog) as Entitlement[];
export const mobileProducts = {
  handovers: "leaf-handling", registration: "leaf-handling", requests: "leaf-handling",
  messages: "leaf-handling", intake: "leaf-handling", stock: "production",
} satisfies Record<MobileFlow, Entitlement>;

export function moduleChange(form: FormData) {
  const slug = form.get("workspace");
  const product = form.get("product");
  const action = form.get("action");
  if (typeof slug !== "string" || !/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(slug)
    || typeof product !== "string" || !Object.hasOwn(productCatalog, product)
    || (action !== "enable" && action !== "disable")) throw new Error("Invalid module change.");
  return { slug, product: product as Entitlement, enable: action === "enable" };
}
