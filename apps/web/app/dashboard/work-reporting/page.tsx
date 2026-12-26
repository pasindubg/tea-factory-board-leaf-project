import { requirePageAccess } from "@/lib/profile";
import { readPayOptions, readMonth } from "@/lib/shared/workforce/data";
import { readWorkCatalog } from "@/lib/shared/workforce/catalog-data";
import { Period, selectedMonth } from "@/lib/shared/workforce/period";
import { WorkReporting } from "@/lib/modules/workforce/work-reporting/screen";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { supabase } = await requirePageAccess("work-reporting");
  const month = selectedMonth((await searchParams).month);
  const [initial, catalog, payOptions] = await Promise.all([
    readMonth(supabase, month, "workforce"),
    readWorkCatalog(supabase),
    readPayOptions(supabase),
  ]);
  return (
    <section key={month}>
      <Period title="Work reporting" month={month} />
      <WorkReporting initial={initial} catalog={catalog} payOptions={payOptions} month={month} />
    </section>
  );
}
