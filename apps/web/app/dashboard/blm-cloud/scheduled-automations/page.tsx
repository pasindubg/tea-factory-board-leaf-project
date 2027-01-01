import { loadListResource } from "@/lib/list-resource-registry";
import { requirePageAccess } from "@/lib/profile";
import { ProcessList } from "@/lib/modules/automations/process-list";

export default async function ScheduledAutomations() {
  await requirePageAccess("scheduled-automations");
  const result = await loadListResource({key:"automations.processes"});
  if (!result.ok) throw new Error(result.error);
  return <ProcessList rows={result.rows} />;
}
