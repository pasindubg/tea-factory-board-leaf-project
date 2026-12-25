import { requirePageAccess } from "@/lib/profile";
import { readEditorCatalog } from "@/lib/shared/workforce/catalog-data";
import { readRows } from "@/lib/shared/workforce/data";
import { selectedMonth } from "@/lib/shared/workforce/period";
import { BasicDataScreen } from "@/lib/modules/workforce/basic-data/screen";

export default async function EmployeeTypeRules() {
  const { supabase } = await requirePageAccess("employee-type-rules");
  const [catalog, types] = await Promise.all([
    readEditorCatalog(supabase, "type-activities"),
    readRows(supabase, "types", selectedMonth()),
  ]);
  return <BasicDataScreen kind="type-activities" catalog={catalog} types={types} />;
}
