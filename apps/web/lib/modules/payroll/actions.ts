"use server";

import { requirePagePermission } from "@/lib/profile";
import { actionFor, mutateRecord, formValues } from "@/lib/shared/workforce/mutations";
import { readPayroll } from "@/lib/shared/workforce/data";
import { friendlyError } from "@/lib/errors";
import { calculate } from "./calculate";
import { monthBounds } from "@/lib/shared/workforce/model";

export async function savePayRule(id: string | null, form: FormData | null) {
  const { supabase } = await requirePagePermission("pay-rules", actionFor(id, form));
  return mutateRecord(supabase, "payroll_rates", id, form, async (data) => {
    const { text, number, day } = formValues(data);
    const pay_type_id = text("pay_type_id");
    const { data: type } = await supabase
      .from("workforce_pay_types")
      .select("basis")
      .eq("id", pay_type_id)
      .maybeSingle();
    if (!type) throw new Error("Choose a pay type.");
    if (!!text("type_id") === !!text("worker_id")) throw new Error("Choose one employee or employee type.");
    const basis = type.basis;
    return {
      day: day(),
      type_id: text("type_id") || null,
      worker_id: text("worker_id") || null,
      pay_type_id,
      basis,
      regular: Math.round(number("regular") * 60),
      base: basis === "Ledger" ? 0 : number("base"),
      ot: number("ot"),
    };
  });
}

export async function saveAdjustment(month: string, id: string | null, form: FormData | null) {
  monthBounds(month);
  const { supabase } = await requirePagePermission("payroll", actionFor(id, form));
  return mutateRecord(supabase, "payroll_adjustments", id, form, (data) => {
    const { text, number, day } = formValues(data);
    return {
      day: day(month),
      worker_id: text("worker_id"),
      kind: text("kind"),
      amount: number("amount"),
      note: text("note").slice(0, 500),
    };
  });
}

export async function refreshPayroll(month: string) {
  const { supabase } = await requirePagePermission("payroll", "view");
  return readPayroll(supabase, month);
}

export async function changeDayPay(month: string, version: string, form: FormData) {
  const { supabase } = await requirePagePermission("payroll", "update");
  const records = await readPayroll(supabase, month);
  if (records.closed || records.version !== version)
    return { error: "Payroll changed. Reload before changing this day." };
  const { day, text, number } = formValues(form);
  let values;
  try {
    const reason = text("reason");
    if (!reason || reason.length > 500) return { error: "Enter a reason (1–500 characters)." };
    const wage = number("wage", true);
    if (wage != null && Number(wage.toFixed(2)) !== wage) return { error: "Use up to two decimal places." };
    values = {
      worker_id: text("worker_id"),
      day: day(month),
      revision: number("revision"),
      pay_type_id: text("pay_type_id") || null,
      wage,
      reason,
    };
  } catch {
    return { error: "Check the date, employee and amount." };
  }
  const { error } = await supabase.from("payroll_overrides").insert(values);
  if (error) return { error: friendlyError(error) };
  return { records: await readPayroll(supabase, month) };
}

export async function finalizePayroll(month: string, version: string) {
  const { supabase } = await requirePagePermission("payroll", "update");
  const records = await readPayroll(supabase, month);
  if (records.closed || records.version !== version)
    return { error: "Payroll changed. Review the refreshed month before finalizing." };
  if (!records.shifts.length || records.employees.some((e) => calculate(e, records).issue))
    return { error: "Resolve all daily pay issues before finalizing." };
  const { error } = await supabase.from("payroll_periods").insert({ day: monthBounds(month).from, version });
  if (error) return { error: friendlyError(error) };
  return { records: await readPayroll(supabase, month) };
}
