import { describe, expect, it } from "vitest";
import { availableWebFlows, mobileFlowsFor, webFlowForPage } from "@/lib/platform/user-feature-access";
import { MODULES, PAGE_DEFINITIONS } from "../roles";

describe("account destinations", () => {
  it("routes stock takers straight to their form and preserves the driver default", () => {
    expect(mobileFlowsFor("stock_taker")[0].home).toBe("/(stock)/home");
    expect(mobileFlowsFor("driver")[0].home).toBe("/(driver)/home");
    expect(mobileFlowsFor("driver", ["registration"])[0].home).toBe("/(field)/lines");
  });
  it("separates inherited, explicitly assigned, and disabled mobile access", () => {
    expect(mobileFlowsFor("manager", null)).toEqual([]);
    expect(mobileFlowsFor("manager", ["stock", "registration"]).map(flow => flow.key)).toEqual(["stock"]);
    expect(mobileFlowsFor("stock_taker", [])).toEqual([]);
    expect(mobileFlowsFor("supplier", ["messages"])[0].home).toBe("/(supplier)/messages");
  });
  it("covers all registered web pages including record-specific URLs", () => {
    const destinations = new Set([...MODULES.map(module => module.key), "personal-settings"]);
    for (const page of PAGE_DEFINITIONS) expect(destinations.has(webFlowForPage(page.key))).toBe(true);
    expect(availableWebFlows("manager").some(flow => flow.key === "users")).toBe(false);
    expect(webFlowForPage("auction-dispatch-lot-detail")).toBe("auction-bundled-dispatch-details");
    expect(webFlowForPage("auction-invoice-new")).toBe("auction-dispatch-detail");
  });
});
