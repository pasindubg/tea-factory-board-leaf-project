import { requirePageAccess } from "@/lib/profile";
import { visibleModules } from "@/lib/platform/visible-modules";
import { formatFullDate } from "@/lib/dates";
import { LeafHandlingOverview } from "@/lib/modules/leaf-handling/overview";
import { SectionLinks } from "./sections/section-links";

export default async function DashboardPage() {
  const context = await requirePageAccess("overview");
  const { supabase, profile } = context;
  const destinations = await visibleModules(supabase, profile);
  const canView = (key: string) => destinations.some(mod => mod.key === key);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="text-2xl font-semibold">Overview</h1>
        <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{formatFullDate(new Date())}</p>
      </header>

      {canView("weighings") && <LeafHandlingOverview {...context} showCustomerCount={canView("suppliers")} />}

      <section aria-label="Available sections">
        <h2 className="mb-3 text-lg font-semibold">Your workspace</h2>
        <SectionLinks items={destinations} />
      </section>
    </div>
  );
}
