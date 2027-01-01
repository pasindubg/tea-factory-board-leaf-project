"use server";

import { requirePagePermission } from "@/lib/profile";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";

export async function updateProcess(id: string, revision: string, form: FormData): Promise<ListMutationResult> {
  const {supabase,profile} = await requirePagePermission("scheduled-automations","update");
  const uuid = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
  const state = form.get("state");
  const interval = form.get("interval");
  if (!uuid.test(id) || !uuid.test(revision) || (state !== "enabled" && state !== "paused") ||
      typeof interval !== "string" || !/^(5|[1-5][05]|60)$/.test(interval)) {
    return {ok:false,error:"Select a valid state and an interval from 5 to 60 minutes."};
  }
  const {data,error} = await supabase.from("automation_processes")
    .update({enabled:state === "enabled",interval_minutes:Number(interval)})
    .eq("factory_id",profile.factory_id).eq("id",id).eq("revision",revision).select("id").maybeSingle();
  if (error || !data) return {ok:false,error:"The process is unavailable or has changed. Refresh and try again."};
  return {ok:true,notice:"Schedule saved."};
}
