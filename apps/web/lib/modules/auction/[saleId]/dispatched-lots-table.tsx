"use client";

import { useRef, useState } from "react";
import { EntityList, type EntityListColumn, type EntityListCommand } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import { LovCombobox } from "@/components/lov-combobox";
import { displayInvoiceNo, useInvoicePrefix } from "@/components/invoice-prefix";
import { SubmitButton } from "@/components/submit-button";
import { AppButton } from "@/components/ui/button";
import type { ListMutationResult } from "@/lib/framework/lists/list-mutations";
import { createDispatchedLotForList, deleteLot, markReprint, updateLot } from "@/lib/modules/auction/actions";
import { BAG_TYPES } from "@/lib/modules/auction/bag-types";
import { LOT_STATES } from "@/lib/modules/auction/lot-states";
import { formatFourDigitNo, formatSaleNo } from "@/lib/modules/auction/sale-number";
import { stateBucket } from "@/lib/modules/auction/state-buckets";
import type { LotRow } from "./lot-row";
import type { InvoicePrefixOption } from "@/lib/modules/auction/invoice-number";
import { LOT_TEXT_LIMITS, lotNumberProps } from "@/lib/modules/auction/lot-fields";

const REPRINTABLE_STATES = new Set(["acknowledged", "valued", "sold"]);
const inputClass = "w-20 rounded border border-stone-300 bg-white px-2 py-1 text-xs text-stone-800 outline-none focus:border-green-600 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100";
const numberInputClass = `${inputClass} text-right`;
const createInputClass = "min-h-9 w-full min-w-20 rounded-md border border-green-300 bg-white px-2 text-sm text-stone-900 outline-none focus:border-green-600 focus:ring-2 focus:ring-green-600/15 dark:border-green-800 dark:bg-stone-900 dark:text-stone-100";

function invoiceLabel(row: LotRow) {
  const invoices = (row.lot_invoices ?? []).map((invoice) => invoice.invoice_no);
  return (invoices.length ? invoices : [row.invoice_no ?? ""])
    .map(formatFourDigitNo)
    .filter(Boolean)
    .join(", ");
}

/** Reads invoiceLabel through the show/hide-prefix preference. */
function InvoiceNoText({ row }: { row: LotRow }) {
  const { visible } = useInvoicePrefix();
  return <>{displayInvoiceNo(invoiceLabel(row), visible) || "—"}</>;
}

function statusCell(row: LotRow, soldLotIds: Set<string>) {
  const displayState = soldLotIds.has(row.id) ? "sold" : row.state;
  const bucket = stateBucket(displayState);
  const netWeight = Number(row.net_wt ?? 0);
  const minNetKg = row.threshold_min_net_kg ?? 0;
  const hasMinimumWeightIssue =
    row.threshold_applies && minNetKg > 0 && netWeight > 0 && netWeight < minNetKg;

  return (
    <div className="flex flex-wrap gap-1.5">
      <span className={`rounded-full px-2 py-0.5 text-xs ${bucket.style}`} title={displayState ?? ""}>
        {bucket.label}
      </span>
      {hasMinimumWeightIssue && (
        <span
          className="rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-900 dark:text-amber-300"
          title={`Net weight ${netWeight.toFixed(2)} kg is below the ${minNetKg.toFixed(2)} kg broker/grade threshold.`}
        >
          Min kg
        </span>
      )}
    </div>
  );
}

function columns(isOwner: boolean, soldLotIds: Set<string>): EntityListColumn<LotRow>[] {
  return [
    {
      key: "lot_source",
      label: "Lot origin",
      accessor: (row) => row.lot_source,
      filter: "select",
      filterOptions: [
        { value: "factory", label: "Factory" },
        { value: "acknowledgement", label: "From ack" },
      ],
      searchOnly: true,
    },
    {
      key: "invoice_no",
      label: "Invoice(s)",
      accessor: (row) => (row.lot_invoices ?? []).map((invoice) => invoice.invoice_no).join(", ") || row.invoice_no || null,
      sortable: true,
      filter: "text",
      prefixColumn: true,
      render: (row) => {
        const invoices = row.lot_invoices ?? [];
        return (
          <div className="font-medium">
            <InvoiceNoText row={row} />
            {invoices.length > 1 && (
              <span className="ml-1 rounded bg-stone-100 px-1.5 py-0.5 text-xs text-stone-500 dark:bg-stone-800 dark:text-stone-400">
                {invoices.length} invoices
              </span>
            )}
            {row.lot_source === "acknowledgement" && (
              <span
                className="ml-1 rounded-full bg-purple-100 px-1.5 py-0.5 text-xs text-purple-800 dark:bg-purple-900 dark:text-purple-300"
                title="This lot was added from the broker acknowledgement PDF."
              >
                From ack
              </span>
            )}
          </div>
        );
      },
      edit: (row, { formId }) => (
        <input
          form={formId}
          name="invoice_no"
          defaultValue={formatFourDigitNo(row.invoice_no)}
          onBlur={(event) => {
            event.currentTarget.value = formatFourDigitNo(event.currentTarget.value);
          }}
          className={inputClass}
        />
      ),
    },
    {
      key: "sale_no",
      label: "Sale",
      accessor: (row) => row.final_sale_no ?? row.provisional_sale_no ?? null,
      sortable: true,
      filter: "text",
      render: (row) => (
        <div className="flex items-center gap-1.5">
          <span className="tabular-nums">{formatSaleNo(row.final_sale_no ?? row.provisional_sale_no) || "—"}</span>
          <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${
            row.final_sale_no
              ? "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300"
              : "bg-stone-100 text-stone-600 dark:bg-stone-800 dark:text-stone-400"
          }`}>
            {row.final_sale_no ? "Final" : "Temporary"}
          </span>
        </div>
      ),
    },
    {
      key: "lot_no",
      label: "Lot no.",
      accessor: (row) => row.lot_no ?? null,
      sortable: true,
      filter: "text",
      edit: (row, { formId }) => (
        <input
          form={formId}
          name="lot_no"
          defaultValue={formatFourDigitNo(row.lot_no)}
          onBlur={(event) => {
            event.currentTarget.value = formatFourDigitNo(event.currentTarget.value);
          }}
          className={inputClass}
          placeholder="Lot no."
        />
      ),
    },
    {
      key: "grade",
      label: "Grade",
      accessor: (row) => row.grade ?? null,
      sortable: true,
      filter: "select",
      // updateLot reads `grade`, so this column opts into the framework's
      // inline LOV editor instead of writing its own renderer.
      lovSource: "auction.grades",
      lovEdit: true,
    },
    {
      key: "bags",
      label: "Bags",
      accessor: (row) => row.bags ?? null,
      sortable: true,
      headerClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      edit: (row, { formId }) => (
        <input form={formId} name="bags" {...lotNumberProps("bags")} defaultValue={row.bags ?? ""} className={numberInputClass} />
      ),
    },
    {
      key: "kg_per_bag",
      label: "kg/bag",
      accessor: (row) => row.kg_per_bag ?? null,
      sortable: true,
      headerClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      render: (row) => row.kg_per_bag == null ? "—" : Number(row.kg_per_bag).toFixed(2),
      edit: (row, { formId }) => (
        <input form={formId} name="kg_per_bag" {...lotNumberProps("kgPerBag")} defaultValue={row.kg_per_bag == null ? "" : Number(row.kg_per_bag)} className={numberInputClass} />
      ),
    },
    {
      key: "sample_allowance",
      label: "Sample kg",
      accessor: (row) => Number(row.sample_allowance ?? 0),
      sortable: true,
      headerClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      render: (row) => Number(row.sample_allowance ?? 0).toFixed(2),
      edit: (row, { formId }) => (
        <input form={formId} name="sample_allowance" {...lotNumberProps("sampleKg")} defaultValue={row.sample_allowance == null ? "" : Number(row.sample_allowance)} className={numberInputClass} />
      ),
    },
    {
      key: "net_wt",
      label: "Net kg",
      accessor: (row) => Number(row.net_wt ?? 0),
      sortable: true,
      headerClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      render: (row) => Number(row.net_wt ?? 0).toFixed(2),
    },
    {
      key: "mf_date",
      label: "M/F date",
      accessor: (row) => row.mf_date ?? null,
      sortable: true,
      filter: "text",
      render: (row) => row.mf_date ?? "—",
      edit: (row, { formId }) => (
        <input form={formId} name="mf_date" type="date" defaultValue={row.mf_date ?? ""} className={inputClass} />
      ),
    },
    {
      key: "bag_type",
      label: "F/H/B",
      accessor: (row) => row.bag_type ?? null,
      sortable: true,
      filter: "select",
      filterOptions: BAG_TYPES.map((bagType) => ({ value: bagType, label: bagType })),
      render: (row) => row.bag_type ?? "—",
      edit: (row, { formId }) => (
        <select form={formId} name="bag_type" defaultValue={row.bag_type ?? ""} className={inputClass}>
          <option value="">—</option>
          {BAG_TYPES.map((bagType) => <option key={bagType} value={bagType}>{bagType}</option>)}
        </select>
      ),
    },
    {
      key: "chest_type",
      label: "Type of chests",
      accessor: (row) => row.chest_type ?? null,
      sortable: true,
      filter: "text",
      lov: false,
      render: (row) => row.chest_type ?? "—",
      edit: (row, { formId }) => (
        <input form={formId} name="chest_type" maxLength={LOT_TEXT_LIMITS.typeOfChests} defaultValue={row.chest_type ?? ""} placeholder="RIGID SAC" className={inputClass} />
      ),
    },
    {
      key: "chest_numbers",
      label: "Chest nos.",
      accessor: (row) => row.chest_numbers ?? null,
      sortable: true,
      filter: "text",
      lov: false,
      render: (row) => row.chest_numbers ?? "—",
      edit: (row, { formId }) => (
        <input form={formId} name="chest_numbers" maxLength={LOT_TEXT_LIMITS.chestNumbers} defaultValue={row.chest_numbers ?? ""} placeholder="1 - 20" className={inputClass} />
      ),
    },
    {
      key: "moisture_level",
      label: "Moisture %",
      accessor: (row) => row.moisture_level == null ? null : Number(row.moisture_level),
      sortable: true,
      headerClassName: "text-right",
      cellClassName: "text-right tabular-nums",
      render: (row) => row.moisture_level == null ? "—" : Number(row.moisture_level).toFixed(1),
      edit: (row, { formId }) => (
        <input form={formId} name="moisture_level" {...lotNumberProps("moisture")} defaultValue={row.moisture_level == null ? "" : Number(row.moisture_level)} className={numberInputClass} />
      ),
    },
    {
      key: "state",
      label: "State",
      accessor: (row) => soldLotIds.has(row.id) ? "sold" : row.state ?? null,
      sortable: true,
      filter: "select",
      filterOptions: LOT_STATES.map((state) => ({ value: state, label: state })),
      render: (row) => statusCell(row, soldLotIds),
      edit: isOwner
        ? (row, { formId }) => (
            <select form={formId} name="state" defaultValue={row.state ?? "invoiced"} className={inputClass}>
              {LOT_STATES.map((state) => <option key={state} value={state}>{state}</option>)}
            </select>
          )
        : undefined,
    },
    {
      key: "shutout",
      label: "Shutout",
      accessor: (row) => row.shutout,
      boolean: true,
      sortable: true,
      filter: "select",
      edit: isOwner
        ? (row, { formId }) => (
            <select form={formId} name="shutout" defaultValue={row.shutout ? "true" : "false"} className={inputClass}>
              <option value="false">No</option>
              <option value="true">Yes</option>
            </select>
          )
        : undefined,
    },
    {
      key: "shutout_reason",
      label: "Shutout reason",
      accessor: (row) => row.shutout_reason ?? null,
      sortable: true,
      filter: "text",
      lov: false,
      cellClassName: "text-xs text-stone-500 dark:text-stone-400",
      render: (row) => row.shutout_reason ?? "—",
      edit: isOwner
        ? (row, { formId }) => (
            <input form={formId} name="shutout_reason" defaultValue={row.shutout_reason ?? ""} className={inputClass} />
          )
        : undefined,
    },
    {
      key: "unsold",
      label: "Un-sold",
      accessor: (row) => row.unsold,
      boolean: true,
      sortable: true,
      filter: "select",
    },
    {
      key: "reprint",
      label: "Re-print",
      accessor: (row) => row.reprint,
      boolean: true,
      sortable: true,
      filter: "select",
    },
  ];
}

function InlineCreateCells({
  formId,
  grades,
  lotPrefixes,
}: {
  formId: string;
  grades: { code: string; name: string; sampleWeight: number | null; defaultKgPerBag: number | null }[];
  lotPrefixes: InvoicePrefixOption[];
}) {
  const sampleInputRef = useRef<HTMLInputElement>(null);
  const [useDifferentPrefix, setUseDifferentPrefix] = useState(false);

  return (
    <>
      <td className="px-4 py-3">
        <input
          form={formId}
          name="invoice_no"
          required
          maxLength={LOT_TEXT_LIMITS.invoiceNo}
          placeholder="e.g. 0058"
          aria-label="Invoice number"
          onBlur={(event) => {
            event.currentTarget.value = formatFourDigitNo(event.currentTarget.value);
          }}
          className={createInputClass}
        />
        {lotPrefixes.length > 1 && (
          <>
            <button
              type="button"
              onClick={() => setUseDifferentPrefix((v) => !v)}
              className="mt-1 block text-[11px] text-green-700 dark:text-green-400 hover:underline"
            >
              {useDifferentPrefix ? "Use active prefix" : "Different prefix"}
            </button>
            {useDifferentPrefix && (
              <select form={formId} name="prefix_id" defaultValue="" aria-label="Invoice number prefix" className={`${createInputClass} mt-1 text-xs`}>
                <option value="">Active prefix</option>
                {lotPrefixes.map((p) => (
                  <option key={p.id} value={p.id}>{p.prefix}{p.active ? " (active)" : ""}</option>
                ))}
              </select>
            )}
          </>
        )}
      </td>
      <td className="px-4 py-3 text-sm text-stone-400">Assigned after save</td>
      <td className="px-4 py-3">
        <input
          form={formId}
          name="lot_no"
          maxLength={LOT_TEXT_LIMITS.lotNo}
          placeholder="Optional"
          aria-label="Lot number"
          onBlur={(event) => {
            event.currentTarget.value = formatFourDigitNo(event.currentTarget.value);
          }}
          className={createInputClass}
        />
      </td>
      <td className="px-4 py-3">
        <LovCombobox
          source="auction.grades"
          name="grade"
          formId={formId}
          required
          placeholder="Grade…"
          ariaLabel="Grade"
          className={createInputClass}
          onSelect={(option) => {
            const grade = grades.find((item) => item.code === option?.value);
            if (sampleInputRef.current && grade?.sampleWeight != null) {
              sampleInputRef.current.value = grade.sampleWeight.toFixed(2);
            }
          }}
        />
      </td>
      <td className="px-4 py-3">
        <input form={formId} name="bags" {...lotNumberProps("bags")} required placeholder="10" aria-label="Bags" className={`${createInputClass} text-right`} />
      </td>
      <td className="px-4 py-3">
        <input
          form={formId}
          name="kg_per_bag"
          {...lotNumberProps("kgPerBag")}
          required
          placeholder="0.00"
          aria-label="Kilograms per bag"
          className={`${createInputClass} text-right`}
        />
      </td>
      <td className="px-4 py-3">
        <input
          ref={sampleInputRef}
          form={formId}
          name="sample_allowance"
          {...lotNumberProps("sampleKg")}
          defaultValue="0"
          aria-label="Sample kilograms"
          className={`${createInputClass} text-right`}
        />
      </td>
      <td className="px-4 py-3 text-right text-xs font-medium text-stone-500 dark:text-stone-400">Calculated</td>
      <td className="px-4 py-3">
        <input form={formId} name="mf_date" type="date" aria-label="Manufacture date" className={createInputClass} />
      </td>
      <td className="px-4 py-3">
        <select form={formId} name="bag_type" defaultValue="" aria-label="Full, half, or bulk bag" className={createInputClass}>
          <option value="">—</option>
          {BAG_TYPES.map((bagType) => <option key={bagType} value={bagType}>{bagType}</option>)}
        </select>
      </td>
      <td className="px-4 py-3">
        <input form={formId} name="chest_type" maxLength={LOT_TEXT_LIMITS.typeOfChests} placeholder="RIGID SAC" aria-label="Type of chests" className={createInputClass} />
      </td>
      <td className="px-4 py-3">
        <input form={formId} name="chest_numbers" maxLength={LOT_TEXT_LIMITS.chestNumbers} placeholder="1 - 20" aria-label="Chest numbers" className={createInputClass} />
      </td>
      <td className="px-4 py-3">
        <input
          form={formId}
          name="moisture_level"
          {...lotNumberProps("moisture")}
          placeholder="0.0"
          aria-label="Moisture level"
          className={`${createInputClass} text-right`}
        />
      </td>
      <td className="px-4 py-3">
        <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs text-blue-800 dark:bg-blue-900 dark:text-blue-300">
          Invoiced
        </span>
      </td>
    </>
  );
}

async function deleteLots(ids: string[], saleId: string): Promise<ListMutationResult> {
  let succeeded = 0;
  const failures: string[] = [];
  for (const id of ids) {
    const result = await deleteLot(id, saleId);
    if (result.ok) succeeded += 1;
    else failures.push(result.error);
  }
  if (succeeded === 0) {
    return { ok: false, error: failures[0] ?? "No lots were deleted." };
  }
  return {
    ok: true,
    notice: `${succeeded} lot${succeeded === 1 ? "" : "s"} deleted${failures.length ? `; ${failures.length} could not be deleted` : ""}.`,
  };
}

export function DispatchedLotsTable({
  initialRows,
  saleId,
  isOwner,
  canEdit,
  canAdd,
  grades,
  lotPrefixes,
  soldLotIds,
  title = "Lot invoices",
  onRowsChange,
}: {
  initialRows: LotRow[];
  saleId: string;
  isOwner: boolean;
  canEdit: boolean;
  canAdd: boolean;
  grades: { code: string; name: string; sampleWeight: number | null; defaultKgPerBag: number | null }[];
  lotPrefixes: InvoicePrefixOption[];
  soldLotIds: string[];
  title?: string;
  onRowsChange?: (rows: LotRow[]) => void;
}) {
  const soldIds = new Set(soldLotIds);
  const definition: ListDefinition<LotRow> = {
    columns: columns(isOwner, soldIds),
    searchToggles: [{ id: "exclude-from-ack", label: "Exclude From ack", query: "lot_source!=acknowledgement" }],
    selectionMode: canEdit ? "multi" : "single",
    add: canAdd,
    edit: canEdit,
    delete: canEdit,
  };
  const commands: EntityListCommand<LotRow>[] = [{
    id: "mark-reprint",
    label: "Re-print",
    pendingLabel: "Marking…",
    visible: canEdit && isOwner,
    disabled: ({ selectedRows }) =>
      selectedRows.length !== 1 || !REPRINTABLE_STATES.has(selectedRows[0]?.state ?? ""),
    disabledReason: ({ selectedRows }) => {
      if (selectedRows.length !== 1) return "Select exactly one lot.";
      if (!REPRINTABLE_STATES.has(selectedRows[0]?.state ?? "")) {
        return "Only an acknowledged, valued, or sold lot can be marked un-sold.";
      }
      return undefined;
    },
    panel: {
      title: "Mark selected lot as re-print",
      action: (formData, { selectedRows }) => markReprint(selectedRows[0]!.id, saleId, formData),
      render: ({ action, close, command }) => (
        <ReprintForm lot={command.selectedRows[0]!} action={action} onCancel={close} />
      ),
    },
  }];

  return (
    <EntityList
      resource={{ key: "auction.dispatch-lots", params: { saleId } }}
      initialRows={initialRows}
      definition={definition}
      getId={(row) => row.id}
      rowLabel={(row) => `lot ${invoiceLabel(row) || row.lot_no || row.id}`}
      title={title}
      description={(rows) => {
        const totalNet = rows.reduce((sum, row) => sum + Number(row.net_wt ?? 0), 0);
        return `${rows.length} lot${rows.length === 1 ? "" : "s"} · ${totalNet.toFixed(2)} kg net`;
      }}
      emptyMessage="No lots yet. Use New lot to enter the invoices under this dispatch invoice."
      filteredEmptyMessage="No lots match these filters."
      canCreate={canAdd}
      create={canAdd ? {
        action: (formData) => createDispatchedLotForList(saleId, formData),
        label: "New lot",
        disabledReason: "Finish the current lot action first.",
        renderRow: ({ formId }) => <InlineCreateCells formId={formId} grades={grades} lotPrefixes={lotPrefixes} />,
      } : undefined}
      createPlacement="toolbar"
      edit={canEdit ? {
        action: (row, formData) => updateLot(row.id, saleId, formData),
        label: "Edit",
        saveLabel: "Save changes",
      } : undefined}
      canDelete={canEdit}
      deleteAction={canEdit ? {
        action: (ids) => deleteLots(ids, saleId),
        disabled: (rows) => rows.some((row) => !isOwner && row.state !== "invoiced"),
        disabledReason: (rows) =>
          rows.some((row) => !isOwner && row.state !== "invoiced")
            ? "Only owners can delete lots after invoicing."
            : undefined,
        title: (count) => `Delete ${count} lot${count === 1 ? "" : "s"}?`,
        description: () => "Owned invoice and valuation records are removed. Financial sale or VAT records safely block deletion. This cannot be undone.",
        confirmLabel: "Delete",
      } : undefined}
      commands={commands}
      onRowsChange={onRowsChange}
    />
  );
}

function ReprintForm({
  lot,
  action,
  onCancel,
}: {
  lot: LotRow;
  action: (formData: FormData) => Promise<void>;
  onCancel: () => void;
}) {
  const invoices = (lot.lot_invoices ?? []).map((invoice) => invoice.invoice_no);
  const label = invoices.length > 1 ? `Invoices: ${invoices.join(", ")}` : `Invoice: ${invoices[0] ?? lot.invoice_no ?? ""}`;

  return (
    <form action={action} className="mt-1 space-y-3 rounded-lg border border-stone-200 p-3 text-left dark:border-stone-700">
      <p className="text-xs text-stone-500 dark:text-stone-400">{label}</p>
      <p className="text-xs leading-5 text-stone-600 dark:text-stone-300">
        This keeps the lot in this sale as history. Adding the same invoice to a later dispatch invoice links the new lot as the re-print.
      </p>
      <label className="block text-xs font-medium text-stone-600 dark:text-stone-300">
        Additional sample kg
        <input
          name="additional_sample_kg"
          type="number"
          min="0"
          step="0.01"
          defaultValue={Number(lot.sample_allowance ?? 0) || ""}
          placeholder="0.00"
          className="mt-1 w-full rounded border border-stone-300 bg-white px-3 py-2 text-sm text-stone-800 dark:border-stone-600 dark:bg-stone-800 dark:text-stone-100"
        />
      </label>
      <div className="flex justify-end gap-2">
        <AppButton type="button" size="sm" onClick={onCancel}>Cancel</AppButton>
        <SubmitButton
          pendingText="Marking…"
          className="min-h-9 rounded-xl border-transparent bg-orange-600 px-3 text-xs text-white hover:bg-orange-700"
        >
          Mark re-print
        </SubmitButton>
      </div>
    </form>
  );
}
