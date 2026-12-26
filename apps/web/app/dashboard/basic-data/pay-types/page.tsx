import { requirePageAccess } from "@/lib/profile";
import { readRows } from "@/lib/shared/workforce/data";
import { selectedMonth } from "@/lib/shared/workforce/period";
import { PayTypes } from "@/lib/modules/workforce/employees/lists";

export default async function Page(){
  const {supabase}=await requirePageAccess("pay-types");
  const month=selectedMonth();
  return <PayTypes types={await readRows(supabase,"payTypes",month)} month={month}/>;
}
