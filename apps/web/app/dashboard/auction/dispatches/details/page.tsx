import { redirect } from "next/navigation";
import { requirePageAccess } from "@/lib/profile";
import { loadListResource } from "@/lib/list-resource-registry";
import { colomboToday } from "@/lib/modules/auction/_actions/_shared";
import { NewBundledDispatchBootstrap } from "@/lib/modules/auction/dispatches/details/new-bundled-dispatch-bootstrap";

/**
 * Fallback landing spot for the "Dispatch Details" nav entry: redirects to
 * the latest physical dispatch if any exist. Only when a factory has zero
 * physical dispatches ever does this show the bootstrap creation form below
 * — the one place a physical dispatch can be created without an existing
 * record to start from.
 */
export default async function DispatchDetailsPage() {
  const { supabase, profile } = await requirePageAccess("auction-dispatch-details");
  const { data: latestDispatch } = await supabase
    .from("auction_bundled_dispatches")
    .select("id")
    .order("dispatch_date_from", { ascending: false })
    .order("dispatch_no", { ascending: false })
    .limit(1);
  const dispatchId = latestDispatch?.[0]?.id as string | undefined;
  if (dispatchId) redirect(`/dashboard/auction/dispatches/${dispatchId}`);

  const warehouses = await loadListResource({ key: "auction.warehouses" });
  if (!warehouses.ok) throw new Error(warehouses.error);

  return (
    <NewBundledDispatchBootstrap
      today={colomboToday()}
      warehouses={warehouses.rows}
      canCreate={profile.role === "owner" || profile.role === "manager"}
    />
  );
}
