"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil } from "lucide-react";
import {
  DetailField,
  DetailLovField,
  DetailRecordPanel,
  DetailWorkspace,
} from "@/components/detail-workspace";
import { showAppToast } from "@/components/action-feedback";
import { startNavigationFeedback } from "@/components/navigation-progress";
import { SubmitButton } from "@/components/submit-button";
import { AppButton } from "@/components/ui/button";
import { completeDispatchGrn, createBundledDispatch, deleteBundledDispatch, markDispatchDispatched, markDispatchInvoiced, updateBundledDispatch } from "@/lib/modules/auction/actions";
import { brokerInvoiceRank, canMarkDispatched, canMarkInvoiced, canRecordDispatchGrn, type DispatchStatus } from "@/lib/modules/auction/dispatch-status";
import { BundledDispatchForm, type WarehouseOption } from "./bundled-dispatch-form";
import { DispatchDetailLists, type DispatchInvoiceRow } from "./dispatch-detail-lists";
import type { AuctionInvoiceOverviewListRow } from "@/lib/list-resources";
import type { GradeOption, NewInvoiceDefaults } from "@/lib/modules/auction/invoices/new-invoice-row";
import type { PhysicalDispatchListRow } from "./dispatch-list";
import { DispatchSideList } from "./dispatch-side-list";

const SEARCH_PANEL_ID = "physical-dispatch-detail-search";

const editInputClass = "w-full rounded-md border border-stone-300 bg-white px-3 py-2 text-sm font-medium normal-case tracking-normal text-stone-800 focus:border-green-600 focus:outline-none dark:border-stone-600 dark:bg-stone-900 dark:text-stone-200 dark:focus:border-green-500";

type DispatchDetailHeader = {
  id: string;
  dispatchNo: string;
  dateFrom: string;
  dateTo: string;
  warehouse: string;
  targetSaleNo: string | null;
  status: DispatchStatus;
  createdAt: string | null;
  /** The lorry that took the load. Inherited by every Dispatch Invoice in this
   * dispatch that does not carry its own. */
  brokerLorryNo: string | null;
  driverName: string | null;
  transporter: string | null;
};

/**
 * Totals across everything in the dispatch. Supplied by the route rather than
 * derived from the `invoices`/`lots` props, because those are already narrowed
 * by the reader's saved or role-locked search — a record's own summary must
 * not change with who is looking at it.
 */
export type DispatchDetailSummary = {
  invoices: number;
  brokerInvoices: number;
  totalBags: number;
  totalNetKg: number;
};

function dateRange(from: string, to: string) {
  return from === to ? from : `${from} – ${to}`;
}

/** created_at is a timestamp; only the calendar day is meaningful here. */
function createdDate(value: string | null) {
  return value ? value.slice(0, 10) : "—";
}

/** Data loading and mapping stay in the route; this component owns the
 * reusable detail UI plus the "New dispatch" creation workflow, which lives
 * here (not a separate overview page) exactly like the broker-invoice
 * detail page owns its own "New invoice" workflow. */
export function DispatchDetailView({
  dispatch,
  dispatches,
  summary,
  invoices,
  lots,
  warehouses,
  grades,
  invoiceDefaults,
  canCreate,
  isOwner,
}: {
  dispatch: DispatchDetailHeader;
  dispatches: PhysicalDispatchListRow[];
  summary: DispatchDetailSummary;
  invoices: DispatchInvoiceRow[];
  lots: AuctionInvoiceOverviewListRow[];
  warehouses: WarehouseOption[];
  /** For the Invoice lots tab's own "+ New invoice" entry row. */
  grades: GradeOption[];
  invoiceDefaults: NewInvoiceDefaults;
  canCreate: boolean;
  isOwner: boolean;
}) {
  const [creatingDispatch, setCreatingDispatch] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [markingDispatched, setMarkingDispatched] = useState(false);
  const [recordingGrn, setRecordingGrn] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  // The status is derived server-side; the page only renders it. "Dispatched"
  // and "GRN" are the only two commands a person triggers — received (once
  // recorded) and catalogued follow automatically from the dispatch invoices
  // inside the dispatch.
  const status = dispatch.status;
  const canDispatch = canMarkDispatched(status);
  const canRecordGrn = canRecordDispatchGrn(status);

  async function markDispatched() {
    setMarkingDispatched(true);
    try {
      const result = await markDispatchDispatched(dispatch.id);
      if (!result.ok) {
        showAppToast(result.error, "error");
        return;
      }
      showAppToast(result.notice ?? "Dispatch marked as dispatched.");
      router.refresh();
    } finally {
      setMarkingDispatched(false);
    }
  }

  async function markInvoiced() {
    const result = await markDispatchInvoiced(dispatch.id);
    if (!result.ok) {
      showAppToast(result.error, "error");
      return;
    }
    showAppToast(result.notice ?? "Dispatch marked as invoiced.");
    router.refresh();
  }

  async function recordGrn() {
    setRecordingGrn(true);
    try {
      const result = await completeDispatchGrn(dispatch.id);
      if (!result.ok) {
        showAppToast(result.error, "error");
        return;
      }
      showAppToast(result.notice ?? "GRN recorded.");
      router.refresh();
    } finally {
      setRecordingGrn(false);
    }
  }

  // The dispatch stores its warehouse by name, so the LOV is preselected by
  // matching that name back to an id.
  const currentWarehouseId = warehouses.find((warehouse) => warehouse.name === dispatch.warehouse)?.id ?? "";

  async function saveDispatch(formData: FormData) {
    const result = await updateBundledDispatch(dispatch.id, formData);
    if (!result.ok) {
      showAppToast(result.error, "error");
      return;
    }
    showAppToast(result.notice ?? "Dispatch updated.");
    setIsEditing(false);
    router.refresh();
  }

  const invoicedCount = invoices.filter((invoice) => brokerInvoiceRank(invoice.status) >= brokerInvoiceRank("invoiced")).length;
  const grnCount = invoices.filter((invoice) => brokerInvoiceRank(invoice.status) >= brokerInvoiceRank("grn")).length;
  const cataloguedCount = invoices.filter((invoice) => brokerInvoiceRank(invoice.status) >= brokerInvoiceRank("catalogued")).length;

  const hasActiveWarehouse = warehouses.some((warehouse) => warehouse.active);
  // Eligible invoices are no longer a precondition: a dispatch is created from
  // its own dates and warehouse, empty.
  const createEnabled = canCreate && hasActiveWarehouse;
  const createDisabledReason = !canCreate
    ? "Only owners and managers can create physical dispatches."
    : !hasActiveWarehouse
      ? "Add an active warehouse in Warehouse Basic Data first."
      : undefined;

  async function createNewDispatch(formData: FormData) {
    const result = await createBundledDispatch(formData);
    if (!result.ok) {
      showAppToast(result.error, "error");
      return;
    }
    showAppToast(result.notice ?? "Dispatch created.");
    if (result.id) {
      startNavigationFeedback();
      router.push(`/dashboard/auction/dispatches/${result.id}`);
    }
    setCreatingDispatch(false);
  }

  return (
    <DetailWorkspace
      rail={
        <DispatchSideList
          rows={dispatches}
          currentId={creatingDispatch ? "" : dispatch.id}
          searchPanelId={SEARCH_PANEL_ID}
          onCreate={createEnabled ? () => setCreatingDispatch(true) : undefined}
          createDisabledReason={createDisabledReason}
        />
      }
      railAriaLabel="Physical dispatches"
      // The rail's own create never renders — a records-only rail hides it —
      // so this is the page's "+", the same one the invoice detail page uses.
      // Always shown, disabled with its reason, rather than silently absent.
      createAction={{
        label: "New dispatch",
        title: createDisabledReason ?? "New dispatch",
        disabled: !createEnabled || creatingDispatch,
        onClick: () => setCreatingDispatch(true),
      }}
      searchAction={{ panelId: SEARCH_PANEL_ID }}
      state={{
        currentKey: status,
        testId: "physical-dispatch-state-indicator",
        menuLabel: "State",
        // All five stages are always shown so the dispatcher can see what is
        // still ahead, even though only two of them are ever clicked.
        steps: [
          { key: "draft", label: "Draft", metric: `${invoices.length} dispatch invoices` },
          { key: "invoiced", label: "Invoiced", metric: `${invoicedCount}/${invoices.length} confirmed` },
          { key: "dispatched", label: "Dispatched", metric: `${lots.length} lots` },
          { key: "received", label: "Received", metric: `${grnCount}/${invoices.length} at GRN` },
          { key: "catalogued", label: "Catalogued", metric: `${cataloguedCount}/${invoices.length} acknowledged` },
        ],
        commands: [
          {
            id: "mark-invoiced",
            label: "Invoice",
            disabled: !canMarkInvoiced(status) || invoices.length === invoicedCount || creatingDispatch,
            busyLabel: "Invoicing…",
            confirm: {
              title: "Invoice this dispatch?",
              description: `This confirms ${invoices.length - invoicedCount} draft dispatch invoice${invoices.length - invoicedCount === 1 ? "" : "s"} in this dispatch and marks the dispatch as invoiced. Once confirmed, only the owner can edit or delete them.`,
              confirmLabel: "Confirm and invoice",
            },
            onSelect: markInvoiced,
          },
          {
            id: "mark-dispatched",
            label: "Dispatch",
            disabled: !canDispatch || markingDispatched || creatingDispatch,
            busy: markingDispatched,
            busyLabel: "Dispatching…",
            onSelect: markDispatched,
          },
          {
            id: "record-grn",
            label: "Record GRN",
            disabled: !canRecordGrn || recordingGrn || creatingDispatch,
            busy: recordingGrn,
            busyLabel: "Recording…",
            onSelect: recordGrn,
          },
        ],
      }}
      deleteAction={isOwner && !creatingDispatch ? {
        title: "Delete this dispatch?",
        description: "This removes the physical dispatch. Its dispatch invoices are not deleted — they become unbundled and eligible for a new dispatch again. This cannot be undone.",
        confirmLabel: "Delete dispatch",
        errorMessage: "Could not delete this dispatch. Please try again.",
        action: () => deleteBundledDispatch(dispatch.id),
        onSuccess: () => {
          startNavigationFeedback();
          router.replace("/dashboard/auction/dispatches/details");
        },
      } : undefined}
    >
      {creatingDispatch ? (
        <DetailRecordPanel
          tone="draft"
          title="New dispatch"
          contentClassName="pt-5"
        >
          <BundledDispatchForm
            today={dispatch.dateFrom}
            warehouses={warehouses}
            action={createNewDispatch}
            onCancel={() => setCreatingDispatch(false)}
          />
        </DetailRecordPanel>
      ) : (
        <>
          <form ref={formRef} action={saveDispatch}>
            <DetailRecordPanel
              title={`Dispatch ${dispatch.dispatchNo}`}
              contentClassName="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
              actions={
                /* Editing a dispatch is owner-only, matching its delete. */
                isOwner ? (
                  isEditing ? (
                    <>
                      <AppButton
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          formRef.current?.reset();
                          setIsEditing(false);
                        }}
                      >
                        Cancel
                      </AppButton>
                      <SubmitButton variant="primary" pendingText="Saving…">
                        Save
                      </SubmitButton>
                    </>
                  ) : (
                    <AppButton type="button" variant="secondary" onClick={() => setIsEditing(true)}>
                      <Pencil aria-hidden="true" className="h-4 w-4" />
                      Edit
                    </AppButton>
                  )
                ) : undefined
              }
            >
              {isEditing ? (
                <>
                  <label className="grid min-w-0 gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    Dispatch date from
                    <input
                      type="date"
                      name="dispatch_date_from"
                      defaultValue={dispatch.dateFrom}
                      required
                      className={editInputClass}
                    />
                  </label>
                  <label className="grid min-w-0 gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    Dispatch date to
                    <input
                      type="date"
                      name="dispatch_date_to"
                      defaultValue={dispatch.dateTo}
                      required
                      className={editInputClass}
                    />
                  </label>
                  <DetailLovField
                    label="Warehouse"
                    source="auction.warehouses"
                    name="warehouse_id"
                    required
                    defaultValue={currentWarehouseId}
                    // Keeps the dispatch's current warehouse readable even if
                    // it has since been deactivated — the source only offers
                    // active ones, so it would otherwise look unset.
                    defaultLabel={dispatch.warehouse === "—" ? "" : dispatch.warehouse}
                  />
                  {/* One lorry and one driver carry the whole load, so they
                      belong here. A Dispatch Invoice that leaves its own blank
                      prints these. */}
                  <label className="grid min-w-0 gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    Lorry no.
                    <input name="broker_lorry_no" defaultValue={dispatch.brokerLorryNo ?? ""} placeholder="e.g. NP CAB-1234" maxLength={40} className={editInputClass} />
                  </label>
                  <label className="grid min-w-0 gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    Driver
                    <input name="driver_name" defaultValue={dispatch.driverName ?? ""} placeholder="Driver name" maxLength={80} className={editInputClass} />
                  </label>
                  <label className="grid min-w-0 gap-1.5 text-xs font-medium uppercase tracking-wide text-stone-500 dark:text-stone-400">
                    Transporter
                    <input name="transporter" defaultValue={dispatch.transporter ?? ""} placeholder="Transporter name" maxLength={80} className={editInputClass} />
                  </label>
                  {/* System-assigned, so it stays read-only while editing. */}
                  <DetailField label="Created date" value={createdDate(dispatch.createdAt)} />
                  <DetailField label="Sale no." value={dispatch.targetSaleNo || "—"} />
                </>
              ) : (
                <>
                  <DetailField label="Sale no." value={dispatch.targetSaleNo || "—"} />
                  <DetailField label="Dispatch date(s)" value={dateRange(dispatch.dateFrom, dispatch.dateTo)} />
                  <DetailField label="Created date" value={createdDate(dispatch.createdAt)} />
                  <DetailField label="Warehouse" value={dispatch.warehouse} />
                  <DetailField label="Lorry no." value={dispatch.brokerLorryNo || "—"} />
                  <DetailField label="Driver" value={dispatch.driverName || "—"} />
                  <DetailField label="Transporter" value={dispatch.transporter || "—"} />
                  <DetailField label="Invoices" value={summary.invoices} />
                  <DetailField label="Dispatch invoices" value={summary.brokerInvoices} />
                  <DetailField label="Total bags" value={summary.totalBags} />
                  <DetailField label="Total net kg" value={`${summary.totalNetKg.toFixed(2)} kg`} />
                </>
              )}
            </DetailRecordPanel>
          </form>
          <DispatchDetailLists
            dispatchId={dispatch.id}
            lots={lots}
            invoices={invoices}
            isOwner={isOwner}
            canEdit={canCreate}
            canCreate={canCreate}
            grades={grades}
            // A lot invoice entered here belongs to THIS dispatch, so its
            // dispatch date is the dispatch's own, not the last one worked on.
            invoiceDefaults={{ ...invoiceDefaults, dispatchDate: dispatch.dateFrom }}
          />
        </>
      )}
    </DetailWorkspace>
  );
}
