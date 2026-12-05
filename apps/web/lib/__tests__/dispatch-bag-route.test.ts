import React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AuctionInvoiceOverviewListRow } from "../list-resources";

const mocks = vi.hoisted(() => ({ gate: vi.fn(), load: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/lib/profile", () => ({ requirePageAccess: mocks.gate }));
vi.mock("@/lib/list-resource-registry", () => ({ loadListResource: mocks.load }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/app/dashboard/auction/dispatches/lot-bag-detail", () => ({ LotBagDetail: () => null }));

import Page from "@/app/dashboard/auction/dispatches/[dispatchId]/lots/[lotId]/page";

describe("lot bag detail access", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Vitest does not run Next's JSX transform.
    vi.stubGlobal("React", React);
    const query = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      maybeSingle: mocks.dispatch,
    };
    mocks.dispatch.mockResolvedValue({ data: { bag_check_mode: "controlled", status: "invoiced", dispatched_at: null }, error: null });
    mocks.gate.mockResolvedValue({ supabase: { from: vi.fn(() => query) }, profile: { factory_id: "factory-a", role: "owner", access_role_id: null } });
  });
  const open = () => Page({ params: Promise.resolve({ dispatchId: "dispatch-a", lotId: "lot-a" }) });

  it("checks page access before loading tenant data", async () => {
    mocks.gate.mockRejectedValue(new Error("permission denied"));
    await expect(open()).rejects.toThrow("permission denied");
    expect(mocks.load).not.toHaveBeenCalled();
  });

  it("rejects a lot absent from the authorized dispatch resource", async () => {
    mocks.load.mockResolvedValue({ ok: true, rows: [{ id: "another-lot" }] });
    await expect(open()).rejects.toThrow("NOT_FOUND");
    expect(mocks.gate).toHaveBeenCalledWith("auction-dispatch-lot-detail");
    expect(mocks.load).toHaveBeenCalledWith({ key: "auction.invoice-overview", params: { dispatchId: "dispatch-a" } });
  });

  it("passes scoped saved bags and dispatch mode to the lot page", async () => {
    const row = { id: "lot-a" } as AuctionInvoiceOverviewListRow;
    mocks.load.mockImplementation(({ key }) => Promise.resolve({ ok: true, rows: key === "auction.dispatch-bags" ? []
      : key === "auction.dispatch-progress" ? [{ id: "dispatch-a", mode: "controlled", status: "invoiced", dispatchedAt: null }] : [row] }));
    const element = await open();
    expect(element.props.lot).toBe(row);
    expect(element.props.lots).toEqual([row]);
    expect(element.props.initialBags).toEqual([]);
    expect(element.props.initialProgress.mode).toBe("controlled");
    expect(mocks.load).toHaveBeenCalledWith({ key: "auction.dispatch-bags", params: { dispatchId: "dispatch-a", lotId: "lot-a" } });
    expect(mocks.load).toHaveBeenCalledWith({ key: "auction.dispatch-progress", params: { dispatchId: "dispatch-a" } });
  });

  it("does not turn a backend failure into an empty successful manifest", async () => {
    mocks.load.mockResolvedValue({ ok: false, error: "resource unavailable" });
    await expect(open()).rejects.toThrow("resource unavailable");
  });
});
