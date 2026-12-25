import { requirePageAccess } from "@/lib/profile";
import { readMonth } from "@/lib/shared/workforce/data";
import { readCatalog } from "@/lib/shared/workforce/catalog-data";
import { Period, selectedMonth } from "@/lib/shared/workforce/period";
import { Performance } from "@/lib/modules/workforce/performance/screen";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { supabase } = await requirePageAccess("workforce-performance");
  const month = selectedMonth((await searchParams).month);
  const [records, catalog] = await Promise.all([
    readMonth(supabase, month, "workforce"),
    readCatalog(supabase, ["performance-templates", "indicators", "activities", "departments", "locations"]),
  ]);
  return (
    <section key={month}>
      <Period title="Employee performance" month={month} />
      <Performance records={records} catalog={catalog} />
    </section>
  );
}
