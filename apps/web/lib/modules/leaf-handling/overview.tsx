import type { requirePageAccess } from "@/lib/profile";
import { applyServerListSearch } from "@/lib/framework/lists/list-search-state";
import { dayRange, formatWeekday, lastNDates, localDateString } from "@/lib/dates";
import { IntakeChart } from "./intake-chart";
import { CollectorIntakeList, RecentWeighingsList, type CollectorIntakeRow } from "./dashboard-lists";

type OverviewProps = Awaited<ReturnType<typeof requirePageAccess>> & { showCustomerCount: boolean };

export async function LeafHandlingOverview({ supabase, profile, showCustomerCount }: OverviewProps) {
  const today = localDateString();
  const todayRange = dayRange(today);
  const week = lastNDates(7);
  const weekStart = dayRange(week[0]).start;

  const [todayResult, customerResult, weekResult, recentResult] =
    await Promise.all([
      supabase
        .from("weighings")
        .select("weight_kg, collector_id, collectors(name)")
        .gte("collected_at", todayRange.start)
        .lt("collected_at", todayRange.end),
      showCustomerCount
        ? supabase.from("suppliers").select("id", { count: "exact", head: true }).eq("active", true)
        : null,
      supabase.from("weighings").select("weight_kg, collected_at").gte("collected_at", weekStart).lt("collected_at", todayRange.end),
      supabase
        .from("weighings")
        .select("id, weight_kg, collected_at, suppliers(name), collectors(name)")
        .order("collected_at", { ascending: false })
        .limit(5),
    ]);

  if (todayResult.error || customerResult?.error || weekResult.error || recentResult.error) {
    return <p role="alert">Could not load the intake summary. Refresh the page to try again.</p>;
  }
  const { data: todayWeighings } = todayResult;
  const { data: weekWeighings } = weekResult;
  const { data: recent } = recentResult;
  const todayTotal = (todayWeighings ?? []).reduce((sum, w) => sum + Number(w.weight_kg), 0);

  const byCollector = new Map<string, CollectorIntakeRow>();
  for (const w of todayWeighings ?? []) {
    const id = w.collector_id ?? "unassigned";
    const name = (w.collectors as unknown as { name: string } | null)?.name ?? "Unknown";
    byCollector.set(id, { id, name, kg: (byCollector.get(id)?.kg ?? 0) + Number(w.weight_kg) });
  }

  const byDay = new Map(week.map((d) => [d, 0]));
  for (const w of weekWeighings ?? []) {
    const d = localDateString(new Date(w.collected_at));
    if (byDay.has(d)) byDay.set(d, (byDay.get(d) ?? 0) + Number(w.weight_kg));
  }
  const chartData = week.map((d) => ({
    day: formatWeekday(`${d}T00:00:00`),
    kg: Number((byDay.get(d) ?? 0).toFixed(2)),
  }));

  const collectorIntakeRows = [...byCollector.values()];
  const recentWeighingRows = (recent ?? []).map((weighing) => ({
    id: weighing.id as string,
    supplier: (weighing.suppliers as unknown as { name: string } | null)?.name ?? "—",
    collector: (weighing.collectors as unknown as { name: string } | null)?.name ?? "—",
    collectedAt: weighing.collected_at as string,
    weightKg: Number(weighing.weight_kg),
  }));
  const [visibleCollectorIntake, visibleRecentWeighings] = await Promise.all([
    applyServerListSearch(supabase, profile, "dashboard-collector-intake", collectorIntakeRows),
    applyServerListSearch(supabase, profile, "dashboard-recent-weighings", recentWeighingRows),
  ]);

  return (
    <div>
      <div className={`mt-6 grid gap-4 ${showCustomerCount ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
        <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-5">
          <p className="text-sm text-stone-500 dark:text-stone-400">Today&apos;s intake</p>
          <p className="mt-2 text-2xl font-semibold">
            {todayTotal.toFixed(2)} <span className="text-base font-normal text-stone-400 dark:text-stone-500">kg</span>
          </p>
        </div>
        <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-5">
          <p className="text-sm text-stone-500 dark:text-stone-400">Weighings today</p>
          <p className="mt-2 text-2xl font-semibold">{(todayWeighings ?? []).length}</p>
        </div>
        {showCustomerCount && (
          <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-5">
            <p className="text-sm text-stone-500 dark:text-stone-400">Active customers</p>
            <p className="mt-2 text-2xl font-semibold">{customerResult?.count ?? "—"}</p>
          </div>
        )}
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <div className="rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 p-5 lg:col-span-2">
          <h2 className="text-sm font-medium text-stone-700 dark:text-stone-300">Intake — last 7 days</h2>
          <div className="mt-4">
            <IntakeChart data={chartData} />
          </div>
        </div>
        <CollectorIntakeList rows={visibleCollectorIntake} />
      </div>

      <div className="mt-6"><RecentWeighingsList rows={visibleRecentWeighings} /></div>
    </div>
  );
}
