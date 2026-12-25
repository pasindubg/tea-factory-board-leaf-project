import { requireProfile } from "@/lib/profile";
import { ALL_WEB_ROLES } from "@/lib/roles";
import { visibleModules } from "@/lib/platform/visible-modules";
import { SectionLinks } from "./section-links";

export default async function SectionsPage() {
  const { supabase, profile } = await requireProfile(ALL_WEB_ROLES);
  const items = await visibleModules(supabase, profile);
  return (
    <section>
      <h1 className="mb-5 text-2xl font-semibold">All sections</h1>
      <SectionLinks items={items} />
    </section>
  );
}
