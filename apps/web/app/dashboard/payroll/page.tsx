import { Payroll } from "@/lib/modules/payroll/screen";
import { requirePageAccess } from "@/lib/profile";
import { readMonth } from "@/lib/shared/workforce/data";
import { Period, selectedMonth } from "@/lib/shared/workforce/period";

export default async function Page({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const { supabase } = await requirePageAccess("payroll");
  const month = selectedMonth((await searchParams).month);
  const records = await readMonth(supabase, month, "payroll");
  return (
    <section key={month}>
      <Period title="Payroll" month={month} />
      <Payroll month={month} initial={records} />
    </section>
  );
}
