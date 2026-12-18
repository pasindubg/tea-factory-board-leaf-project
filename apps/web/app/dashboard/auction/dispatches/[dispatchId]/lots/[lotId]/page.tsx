import { notFound } from "next/navigation";
import { requirePageAccess } from "@/lib/profile";
import { loadListResource } from "@/lib/list-resource-registry";
import { LotBagDetail } from "@/lib/modules/auction/dispatches/lot-bag-detail";

export default async function LotBagDetailPage({ params }: {
  params: Promise<{ dispatchId: string; lotId: string }>;
}) {
  const { supabase, profile } = await requirePageAccess("auction-dispatch-lot-detail");
  const { dispatchId, lotId } = await params;
  const result = await loadListResource({ key: "auction.invoice-overview", params: { dispatchId } });
  if (!result.ok) throw new Error(result.error);
  // The existing registry applies both tenant and physical-dispatch membership.
  const lot = result.rows.find((row) => row.id === lotId);
  if (!lot) notFound();
  const [progressResult, bagsResult, permissionResult] = await Promise.all([
    loadListResource({ key: "auction.dispatch-progress", params: { dispatchId } }),
    loadListResource({ key: "auction.dispatch-bags", params: { dispatchId, lotId } }),
    profile.access_role_id && profile.role !== "owner"
      ? supabase.from("role_page_permissions").select("can_update")
        .eq("factory_id", profile.factory_id).eq("role_id", profile.access_role_id)
        .eq("page_key", "auction-dispatch-lot-detail").maybeSingle()
      : Promise.resolve({ data: null, error: null }),
  ]);
  if (!progressResult.ok) throw new Error(progressResult.error);
  const progress = progressResult.rows[0];
  if (!progress) notFound();
  if (!bagsResult.ok) throw new Error(bagsResult.error);
  if (permissionResult.error) throw new Error(permissionResult.error.message);
  const canUpdate = profile.role === "owner" || !profile.access_role_id || permissionResult.data?.can_update === true;
  return <LotBagDetail key={lot.id} dispatchId={dispatchId} lot={lot} lots={result.rows}
    initialBags={bagsResult.rows} initialProgress={progress} canUpdate={canUpdate} />;
}
