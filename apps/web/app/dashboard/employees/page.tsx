import { requirePageAccess } from "@/lib/profile";
import { readPayOptions, readRows } from "@/lib/shared/workforce/data";
import { readCatalog } from "@/lib/shared/workforce/catalog-data";
import { selectedMonth } from "@/lib/shared/workforce/period";
import { Employees } from "@/lib/modules/workforce/employees/lists";

export default async function Page() {
  const { supabase } = await requirePageAccess("employees");
  const month = selectedMonth();
  const [employees, types, catalog, payOptions] = await Promise.all([
    readRows(supabase, "employees", month),
    readRows(supabase, "types", month),
    readCatalog(supabase, ["employment-types", "departments", "designations", "locations"]),
    readPayOptions(supabase),
  ]);
  return <Employees employees={employees} types={types} catalog={catalog} payOptions={payOptions} month={month} />;
}
