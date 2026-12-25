"use client";

import { useState, type FormEvent } from "react";
import { EntityList, EntityListTabs, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { showAppToast } from "@/components/action-feedback";
import { lkr } from "@/lib/money";
import type { BaseRateListRow, QualityTierListRow } from "@/lib/list-resources";
import { saveBaseRate, saveSettings, saveTier, setTierActive } from "@/lib/modules/leaf-handling/payments/actions";

export type PaymentSettingsValues = {
  transportPerKg: string;
  waterPenaltyMode: "per_kg" | "percent";
  waterPenaltyPerKg: string;
  defaultWaterPenaltyPct: string;
};

const deductionInput = "mt-1 w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm focus:border-green-600 focus:outline-none disabled:cursor-not-allowed disabled:bg-stone-100 disabled:text-stone-500 dark:border-stone-600 dark:bg-stone-900 dark:focus:border-green-500 dark:disabled:bg-stone-800";
const today = () => new Date().toISOString().slice(0, 10);

const RATE_COLUMNS: EntityListColumn<BaseRateListRow>[] = [
  { key: "pricePerKg", input: { type: "number", name: "price_per_kg", min: 0.01, step: 0.01, required: true }, label: "Rate (LKR/kg)", accessor: (row) => Number(row.pricePerKg), sortable: true, searchInput: "number", lov: false, cellClassName: "text-right font-medium tabular-nums", render: (row) => lkr(row.pricePerKg) },
  { key: "effectiveFrom", minWidth: 185, input: () => ({ type: "date", name: "effective_from", value: today(), required: true }), label: "Effective from", accessor: (row) => row.effectiveFrom, sortable: true, searchInput: "date" },
  { key: "effectiveTo", label: "Effective to", accessor: (row) => row.effectiveTo ?? "Current", sortable: true, searchInput: "date", render: (row) => row.effectiveTo ?? <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs text-green-800 dark:bg-green-900 dark:text-green-300">Current</span> },
];

const RATE_LIST = {
  columns: RATE_COLUMNS,
  selectionMode: "single",
  add: true,
  edit: false,
  delete: false,
} satisfies ListDefinition<BaseRateListRow>;

const TIER_COLUMNS: EntityListColumn<QualityTierListRow>[] = [
  {
    key: "name",
    label: "Name",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    lov: false,
    cellClassName: "font-medium",
    input: { required: true, label: "Tier name" },
  },
  {
    key: "bonusKind",
    label: "Bonus type",
    accessor: (row) => row.bonusKind,
    sortable: true,
    filter: "select",
    render: (row) => row.bonusKind === "percent" ? "% of base" : "Flat LKR/kg",
    input: ({ row }) => ({ name: "bonus_kind", value: row?.bonusKind ?? "flat", choices: [
      { value: "flat", label: "Flat LKR/kg" }, { value: "percent", label: "% of base" },
    ] }),
  },
  {
    key: "bonusValue",
    label: "Value",
    accessor: (row) => Number(row.bonusValue),
    sortable: true,
    searchInput: "number",
    lov: false,
    headerClassName: "text-right",
    cellClassName: "text-right tabular-nums",
    render: (row) => Number(row.bonusValue).toFixed(2),
    input: ({ row }) => ({ type: "number", name: "bonus_value", label: "Bonus value", value: row?.bonusValue ?? 0, min: 0, step: 0.01, required: true }),
  },
  {
    key: "sortOrder",
    label: "Rank",
    accessor: (row) => row.sortOrder,
    sortable: true,
    searchInput: "number",
    lov: false,
    headerClassName: "text-right",
    cellClassName: "text-right tabular-nums",
    input: ({ row, rows }) => ({ type: "number", name: "sort_order", label: "Tier rank", step: 1, value: row?.sortOrder ?? (rows?.at(-1)?.sortOrder ?? 0) + 10 }),
  },
  {
    key: "active",
    label: "Status",
    accessor: (row) => row.active ? "active" : "inactive",
    sortable: true,
    filter: "select",
    filterOptions: [
      { value: "active", label: "active" },
      { value: "inactive", label: "inactive" },
    ],
    render: (row) => (
      <span className={`rounded-full px-2 py-0.5 text-xs ${row.active ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300" : "bg-stone-100 text-stone-500 dark:bg-stone-800 dark:text-stone-400"}`}>
        {row.active ? "active" : "inactive"}
      </span>
    ),
  },
];

const TIER_LIST = {
  columns: TIER_COLUMNS,
  selectionMode: "single",
  add: true,
  edit: true,
  delete: false,
  commands: [
    { id: "deactivate", label: "Deactivate", requiresSelection: true },
    { id: "activate", label: "Activate", requiresSelection: true },
  ],
} satisfies ListDefinition<QualityTierListRow>;

export function PaymentSettingsLists({
  rates,
  tiers,
  settings,
  canManage,
  isOwner,
}: {
  rates: BaseRateListRow[];
  tiers: QualityTierListRow[];
  settings: PaymentSettingsValues;
  canManage: boolean;
  isOwner: boolean;
}) {
  return (
    <EntityListTabs
      defaultTab="rates"
      tabs={[
        { id: "rates", label: "Base rates", content: <BaseRatesList initialRows={rates} canManage={canManage} /> },
        { id: "tiers", label: "Quality tiers", content: <QualityTiersList initialRows={tiers} isOwner={isOwner} /> },
        { id: "deductions", label: "Deductions", content: <DeductionsSettings initialSettings={settings} canManage={canManage} /> },
      ]}
    />
  );
}

function BaseRatesList({ initialRows, canManage }: { initialRows: BaseRateListRow[]; canManage: boolean }) {
  return (
    <EntityList
      resource={{ key: "payments.base-rates" }}
      initialRows={initialRows}
      definition={RATE_LIST}
      getId={(row) => row.id}
      rowLabel={(row) => `base rate effective ${row.effectiveFrom}`}
      title="Base green-leaf rate"
      description="Effective-dated per-kg rates. Adding a rate closes the current period automatically without changing history."
      canCreate={canManage}
      emptyMessage="No base rate history yet."
      beforeTable={(resourceRows) => <CurrentRateSummary resourceRows={resourceRows} />}
      create={{
        action: saveBaseRate,
        label: "New rate",
        inline: true,
        disabledReason: canManage ? "Finish adding the current rate first." : "Only owners and managers can set base rates.",
      }}
    />
  );
}

function CurrentRateSummary({ resourceRows }: { resourceRows: BaseRateListRow[] }) {
  const currentRate = resourceRows.find((rate) => rate.effectiveTo === null);
  return <div className="border-b border-stone-100 px-4 py-3 text-sm dark:border-stone-800">Current: <span className="font-semibold">{currentRate ? `${lkr(currentRate.pricePerKg)}/kg from ${currentRate.effectiveFrom}` : "not set"}</span></div>;
}

function QualityTiersList({ initialRows, isOwner }: { initialRows: QualityTierListRow[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "payments.quality-tiers" }}
      initialRows={initialRows}
      definition={TIER_LIST}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Quality tiers (superleaf)"
      description="Bonuses applied above the base rate. The factory owner controls this financial catalog."
      canCreate={isOwner}
      emptyMessage="No quality tiers yet."
      create={{
        action: saveTier,
        label: "New tier",
        inline: true,
        disabledReason: isOwner ? "Finish the current tier change first." : "Only the factory owner can add quality tiers.",
      }}
      edit={{
        canEdit: isOwner,
        action: (row, formData) => {
          formData.set("id", row.id);
          return saveTier(formData);
        },
        saveLabel: "Save changes",
      }}
      commands={[
        {
          id: "deactivate",
          label: "Deactivate",
          visible: isOwner,
          disabled: ({ selectedRows }) => selectedRows.length !== 1 || !selectedRows[0].active,
          run: ({ selectedRows }) => tierStatusAction(selectedRows[0].id, false),
        },
        {
          id: "activate",
          label: "Activate",
          visible: isOwner,
          disabled: ({ selectedRows }) => selectedRows.length !== 1 || selectedRows[0].active,
          run: ({ selectedRows }) => tierStatusAction(selectedRows[0].id, true),
        },
      ]}
    />
  );
}

function tierStatusAction(id: string, active: boolean) {
  const formData = new FormData();
  formData.set("selected_ids", id);
  formData.set("active", String(active));
  return setTierActive(formData);
}

function DeductionsSettings({ initialSettings, canManage }: { initialSettings: PaymentSettingsValues; canManage: boolean }) {
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await saveSettings(new FormData(event.currentTarget));
      if (!result.ok) {
        showAppToast(result.error, "error");
        return;
      }
      showAppToast(result.notice ?? "Deduction defaults saved.");
    } catch {
      showAppToast("Deduction defaults could not be saved. Please try again.", "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-[1.25rem] border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-700 dark:bg-stone-900" aria-labelledby="deduction-settings-title">
      <h2 id="deduction-settings-title" className="text-base font-semibold text-stone-900 dark:text-stone-100">Deduction defaults</h2>
      <p className="mt-1 max-w-4xl text-sm text-stone-500 dark:text-stone-400">
        Transport applies to supplier kilograms automatically. The selected water-penalty mode is charged only on deliveries marked as wet at intake.
      </p>
      <form onSubmit={submit} className="mt-5 flex flex-wrap items-end gap-3">
        <label className="text-sm">
          Transport (LKR/kg)
          <input name="transport_per_kg" type="number" step="0.01" min="0" defaultValue={initialSettings.transportPerKg} disabled={!canManage || saving} className={`${deductionInput} w-40`} />
        </label>
        <label className="text-sm">
          Water penalty mode
          <select name="water_penalty_mode" defaultValue={initialSettings.waterPenaltyMode} disabled={!canManage || saving} className={`${deductionInput} w-48`}>
            <option value="percent">% of delivery value</option>
            <option value="per_kg">Flat LKR/kg</option>
          </select>
        </label>
        <label className="text-sm">
          Penalty rate (%)
          <input name="default_water_penalty_pct" type="number" step="0.01" min="0" max="100" defaultValue={initialSettings.defaultWaterPenaltyPct} disabled={!canManage || saving} className={`${deductionInput} w-36`} />
        </label>
        <label className="text-sm">
          Penalty rate (LKR/kg)
          <input name="water_penalty_per_kg" type="number" step="0.01" min="0" defaultValue={initialSettings.waterPenaltyPerKg} disabled={!canManage || saving} className={`${deductionInput} w-40`} />
        </label>
        {canManage && (
          <button type="submit" disabled={saving} className="rounded-md bg-green-700 px-4 py-2 text-sm font-medium text-white hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-green-600 dark:hover:bg-green-700">
            {saving ? "Saving…" : "Save defaults"}
          </button>
        )}
      </form>
      <p className="mt-3 text-xs text-stone-500 dark:text-stone-400">
        Fill the field matching the selected mode; the other rate is retained but ignored. {canManage ? "" : "Only owners and managers can change these values."}
      </p>
    </section>
  );
}
