import { requirePageAccess } from "@/lib/profile";
import { readRows } from "@/lib/shared/workforce/data";
import { selectedMonth } from "@/lib/shared/workforce/period";
import { EmployeeTypes } from "@/lib/modules/workforce/employees/lists";

export default async function Page(){
  const {supabase}=await requirePageAccess("employee-types");
  const month=selectedMonth();
  return <EmployeeTypes types={await readRows(supabase,"types",month)} month={month}/>;
}
