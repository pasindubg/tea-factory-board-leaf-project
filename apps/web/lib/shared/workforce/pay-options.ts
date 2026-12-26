import type { Assignment, PayType } from "./model";

// A personal assignment supplements group choices. Precedence is resolved
// separately, after the user has selected a pay type.
export function eligiblePayTypes(
  types: PayType[],
  rules: Assignment[],
  worker: string | undefined,
  group: string | undefined,
  day: string,
) {
  const ids = new Set(
    rules
      .filter(
        (rule) => rule.day <= day && ((worker && rule.worker_id === worker) || (group && rule.type_id === group)),
      )
      .map((rule) => rule.pay_type_id),
  );
  return types.filter((type) => type.active && ids.has(type.id));
}

export const payChoices = (types: PayType[]) => types.map((type) => ({ value: type.id, label: type.name }));
export const payLabel = (types: PayType[], id?: string | null) => types.find((type) => type.id === id)?.name;
