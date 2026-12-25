import { requirePageAccess } from "@/lib/profile";
import { readRows } from "@/lib/shared/workforce/data";
import { selectedMonth } from "@/lib/shared/workforce/period";
import { PayRules } from "@/lib/modules/payroll/lists";

export default async function Page() {
  const {supabase}=await requirePageAccess("pay-rules");
  const month=selectedMonth();
  const [types,employees,rates]=await Promise.all([readRows(supabase,"types",month),readRows(supabase,"employees",month),readRows(supabase,"rates",month)]);
  return <PayRules month={month} records={{types,employees,rates,shifts:[],adjustments:[]}}/>;
}
