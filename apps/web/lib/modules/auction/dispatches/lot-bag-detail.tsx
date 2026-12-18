"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DetailWorkspace, DetailRecordPanel, DetailField, DETAIL_FIELD_INPUT_CLASS } from "@/components/detail-workspace";
import { DetailSideList } from "@/components/detail-side-list";
import { EntityList, EntityListResource } from "@/components/entity-list";
import { ListSearchPanel, ListSurface, type ListDefinition } from "@/components/list-controls";
import { ConfirmationDialog } from "@/components/confirmation-dialog";
import { AppButton } from "@/components/ui/button";
import { showAppToast } from "@/components/action-feedback";
import type { AuctionDispatchBagListRow, AuctionDispatchProgressRow, AuctionInvoiceOverviewListRow } from "@/lib/list-resources";
import { enableDispatchBagChecks, startDispatchBagChecks, confirmDispatchBagFromScale } from "./bag-actions";
import { createDispatchScaleAdapter } from "@/lib/modules/auction/dispatches/dispatch-scale-adapter";
import {
  assessBagWeight, confirmDispatchBag, createPendingBags, isLotBagDispatchComplete, kgToGrams,
  type BagWeightPolicy, type DispatchBag, type ScaleReading,
} from "@/lib/modules/auction/dispatches/dispatch-bags";

const BAG_COLUMNS: ListDefinition<DispatchBag>["columns"] = [
  { key: "bagNumber", label: "Bag number", accessor: (bag) => bag.bagNumber, searchInput: "number", lov: false },
  { key: "status", label: "Preview status", accessor: (bag) => bag.confirmation ? "Dispatched" : "Pending", filter: "select", filterOptions: [{ value: "Pending", label: "Pending" }, { value: "Dispatched", label: "Dispatched" }] },
];
const BAG_LIST = { columns: BAG_COLUMNS, selectionMode: "single", add: false, edit: false, delete: false } satisfies ListDefinition<DispatchBag>;
const LOT_COLUMNS: ListDefinition<AuctionInvoiceOverviewListRow>["columns"] = [
  { key: "invoiceNo", label: "Invoice", accessor: (lot) => lot.invoiceNo, filter: "text" },
  { key: "grade", label: "Grade", accessor: (lot) => lot.grade, filter: "text" },
];

function LotBagPreview({ dispatchId, lot, lots, enableAction }: {
  dispatchId: string;
  lot: AuctionInvoiceOverviewListRow;
  lots: AuctionInvoiceOverviewListRow[];
  enableAction?: ReactNode;
}) {
  // A preview rendering limit, not a limit on the future persisted manifest.
  const usableCount = Number.isInteger(lot.bags) && Number(lot.bags) > 0 && Number(lot.bags) <= 1_000;
  const [bags, setBags] = useState(() => usableCount ? createPendingBags(lot.id, lot.bags!) : []);
  const [under, setUnder] = useState("100");
  const [over, setOver] = useState("100");
  const [weight, setWeight] = useState(String(lot.kgPerBag ?? ""));
  const [stable, setStable] = useState(true);
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [pending, setPending] = useState<{ bagNumber: number; reading: ScaleReading } | null>(null);
  const [now, setNow] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const loadId = useRef<string | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    return () => { window.clearInterval(timer); void audio.current?.close(); };
  }, []);

  const policy: BagWeightPolicy = {
    targetGrams: kgToGrams(lot.kgPerBag ?? "") ?? 0,
    underToleranceGrams: /^\d+$/.test(under) ? Number(under) : NaN,
    overToleranceGrams: /^\d+$/.test(over) ? Number(over) : NaN,
  };
  const assessment = assessBagWeight(policy, reading, now);
  const checked = bags.filter((bag) => bag.confirmation).length;
  const complete = isLotBagDispatchComplete({ lotId: lot.id, expectedBags: lot.bags ?? 0, bags });

  async function tone(success: boolean) {
    if (!audio.current || audio.current.state !== "running") return;
    const oscillator = audio.current.createOscillator();
    const gain = audio.current.createGain();
    oscillator.type = success ? "sine" : "square";
    oscillator.frequency.value = success ? 880 : 220;
    gain.gain.setValueAtTime(0.08, audio.current.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.current.currentTime + 0.25);
    oscillator.connect(gain).connect(audio.current.destination);
    oscillator.start();
    oscillator.stop(audio.current.currentTime + 0.3);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }

  async function enableSound() {
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSoundEnabled(audio.current.state === "running");
      await tone(true);
    } catch {
      showAppToast("Sound is unavailable in this browser. Follow the visible weight warnings.", "error");
    }
  }

  function capture() {
    const grams = kgToGrams(weight);
    if (grams === null) {
      setReading(null);
      showAppToast("Enter kilograms with at most three decimal places.", "error");
      void tone(false);
      return;
    }
    loadId.current ??= crypto.randomUUID();
    const timestamp = Date.now();
    const next: ScaleReading = {
      id: crypto.randomUUID(), deviceId: "preview-scale", loadId: loadId.current,
      source: "simulator", netGrams: grams, stable, receivedAtMs: timestamp,
    };
    setReading(next);
    setNow(timestamp);
    if (assessBagWeight(policy, next, timestamp).status !== "ready") void tone(false);
  }

  function selectBag(bag: DispatchBag) {
    const result = confirmDispatchBag(bags, bag.bagNumber, policy, reading, Date.now());
    if (!result.ok || !reading) {
      showAppToast(result.ok ? "Capture a reading first." : result.error, "error");
      void tone(false);
      return;
    }
    setPending({ bagNumber: bag.bagNumber, reading: { ...reading } });
  }

  function confirm() {
    if (!pending) return;
    const result = reading?.id === pending.reading.id
      ? confirmDispatchBag(bags, pending.bagNumber, policy, pending.reading, Date.now())
      : { ok: false as const, error: "Reading changed. Select the bag again." };
    setPending(null);
    if (!result.ok) {
      showAppToast(result.error, "error");
      void tone(false);
      return;
    }
    setBags(result.bags);
    setReading(null);
    showAppToast(`Bag ${pending.bagNumber} dispatched in preview only.`);
    void tone(true);
  }

  return (
    <DetailWorkspace
      railAriaLabel="Lots in this dispatch"
      searchAction={{ panelId: "dispatch-bag-lot-search", label: "Find lot" }}
      headerActions={<span className="text-sm font-semibold">Lot details · Invoice {lot.invoiceNo}</span>}
      rail={<DetailSideList
        resource={{ key: "auction.invoice-overview", params: { dispatchId } }}
        initialRows={lots} columns={LOT_COLUMNS} getId={(row) => row.id} rowLabel={(row) => row.invoiceNo}
        searchPanelId="dispatch-bag-lot-search" emptyMessage="No lots." filteredEmptyMessage="No matching lots."
        sideList={{
          href: (row) => `/dashboard/auction/dispatches/${dispatchId}/lots/${row.id}`,
          isActive: (row) => row.id === lot.id, sortColumnKey: "invoiceNo", searchLabel: "Find lot",
          content: (row) => <><p className="font-semibold">{row.invoiceNo}</p><p className="text-sm">{row.grade} · {row.bags ?? "—"} bags</p></>,
        }}
      />}
    >
      {enableAction}
      <p role="note" className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:bg-amber-950 dark:text-amber-100">
        Bag-check preview — readings are simulated. Nothing is saved and real dispatch statuses do not change.
        Leaving or reloading this page clears the preview. A real scale is not configured in this environment.
      </p>
      <DetailRecordPanel title="Lot details">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <DetailField label="Invoice" value={lot.invoiceNo} />
          <DetailField label="Catalogue lot" value={lot.lotNo ?? "Not assigned"} />
          <DetailField label="Grade (all bags)" value={lot.grade ?? "—"} />
          <DetailField label="Bags" value={lot.bags ?? "Not set"} />
          <DetailField label="Target per bag" value={lot.kgPerBag == null ? "Not set" : `${lot.kgPerBag.toFixed(3)} kg`} />
          <DetailField label="Auction status" value={lot.state ?? "—"} />
          <DetailField label="Bag dispatch preview" value={complete ? "Dispatched (preview)" : `${checked} / ${lot.bags ?? 0} checked`} />
          <DetailField label="Weighing basis" value="Net tea weight; scale tared" />
        </div>
      </DetailRecordPanel>
      <DetailRecordPanel title="Weight check" description="Preview defaults: 100 g below and 100 g above target. Both boundary weights are accepted. Tolerances lock after the first bag.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">Allowed below (g)<input className={DETAIL_FIELD_INPUT_CLASS} type="number" min="0" step="1" value={under} disabled={checked > 0} onChange={(event) => { setUnder(event.target.value); setReading(null); }} /></label>
          <label className="text-sm">Allowed above (g)<input className={DETAIL_FIELD_INPUT_CLASS} type="number" min="0" step="1" value={over} disabled={checked > 0} onChange={(event) => { setOver(event.target.value); setReading(null); }} /></label>
          <label className="text-sm">Simulated net weight (kg)<input className={DETAIL_FIELD_INPUT_CLASS} type="number" min="0" step="0.001" value={weight} onChange={(event) => { setWeight(event.target.value); setReading(null); }} /></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={stable} onChange={(event) => { setStable(event.target.checked); setReading(null); }} />Stable reading</label>
          <AppButton onClick={capture} disabled={complete || bags.length === 0}>Capture simulated reading</AppButton>
          <AppButton onClick={() => { loadId.current = null; setReading(null); setWeight("0"); }}>Simulate bag removed / zero</AppButton>
          <AppButton onClick={() => void enableSound()}>{soundEnabled ? "Test sound" : "Enable sounds"}</AppButton>
        </div>
        <p role="status" aria-live="polite" className={`mt-4 rounded-lg p-3 text-sm ${assessment.status === "ready" ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-950"}`}>
          {reading ? `${(reading.netGrams / 1_000).toFixed(3)} kg · ` : ""}{assessment.message}
        </p>
      </DetailRecordPanel>
      {!usableCount ? <p role="alert">Set the lot’s bag count first. This preview supports 1–1,000 bags.</p> : (
        <EntityList scope={`dispatch-bag-preview-${lot.id}`} initialRows={bags} definition={BAG_LIST}
          getId={(bag) => String(bag.bagNumber)} rowLabel={(bag) => `Bag ${bag.bagNumber}`} emptyMessage="No bags."
          renderMode="matrix"
          render={({ visibleRows, controls }) => (
            <ListSurface title="Bags" description={`${checked} of ${bags.length} dispatched in preview. Remove each bag before capturing the next one.`}>
              <ListSearchPanel columns={BAG_COLUMNS} controls={controls} label="Find bag" />
              <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {visibleRows.map((bag) => (
                  <AppButton key={bag.bagNumber} disabled={Boolean(bag.confirmation)} onClick={() => selectBag(bag)}
                    aria-label={`Bag ${bag.bagNumber}: ${bag.confirmation ? "dispatched in preview" : "pending"}`}
                    className={`aspect-square h-auto flex-col whitespace-normal border-2 ${bag.confirmation ? "border-green-600 bg-green-100 text-green-950 disabled:opacity-100" : "border-stone-300"}`}>
                    <span className="text-lg font-bold">Bag {bag.bagNumber}</span>
                    <span>{lot.grade}</span>
                    <span className="text-xs">{bag.confirmation ? `${(bag.confirmation.reading.netGrams / 1_000).toFixed(3)} kg · Dispatched (preview)` : "Pending"}</span>
                  </AppButton>
                ))}
              </div>
              {visibleRows.length === 0 ? <p className="p-4 text-sm">No bags match these filters.</p> : null}
            </ListSurface>
          )}
        />
      )}
      <ConfirmationDialog open={pending !== null} title={`Dispatch bag ${pending?.bagNumber ?? ""}?`}
        description={`Confirm ${(pending ? pending.reading.netGrams / 1_000 : 0).toFixed(3)} kg of ${lot.grade ?? "tea"}. This is a preview and will not save a dispatch. Readings expire after 5 seconds.`}
        confirmLabel="Yes, mark in preview" onConfirm={confirm} onCancel={() => setPending(null)} />
    </DetailWorkspace>
  );
}

const SAVED_BAG_COLUMNS: ListDefinition<AuctionDispatchBagListRow>["columns"] = [
  { key: "bagNumber", label: "Bag number", accessor: (bag) => bag.bagNumber, searchInput: "number", lov: false },
  { key: "status", label: "Status", accessor: (bag) => bag.confirmedAt ? "Dispatched" : "Pending", filter: "select", filterOptions: [{ value: "Pending", label: "Pending" }, { value: "Dispatched", label: "Dispatched" }] },
];
const SAVED_BAG_LIST = { columns: SAVED_BAG_COLUMNS, selectionMode: "single", add: false, edit: false, delete: false } satisfies ListDefinition<AuctionDispatchBagListRow>;

export function LotBagDetail(props: {
  dispatchId: string;
  lot: AuctionInvoiceOverviewListRow;
  lots: AuctionInvoiceOverviewListRow[];
  initialBags: AuctionDispatchBagListRow[];
  initialProgress: AuctionDispatchProgressRow;
  canUpdate: boolean;
}) {
  return <EntityListResource resource={{ key: "auction.dispatch-progress", params: { dispatchId: props.dispatchId } }}
    initialRows={[props.initialProgress]}>
    {({ rows, mutate }) => {
      const progress = rows[0] ?? props.initialProgress;
      if (progress.mode === "controlled") return <ControlledLotBagDetail {...props} progress={progress} />;
      const eligible = props.canUpdate && !progress.dispatchedAt && ["draft", "invoiced"].includes(progress.status);
      return <LotBagPreview dispatchId={props.dispatchId} lot={props.lot} lots={props.lots}
        enableAction={eligible ? <div className="rounded-xl border border-stone-300 p-4 text-sm">
          <p className="mb-3">This dispatch uses the legacy workflow. Enabling bag verification locks its physical bag manifest and requires a connected, tared scale before departure.</p>
          <AppButton onClick={() => void mutate(() => enableDispatchBagChecks(props.dispatchId))}>Enable bag verification</AppButton>
        </div> : undefined} />;
    }}
  </EntityListResource>;
}

function ControlledLotBagDetail({ dispatchId, lot, lots, initialBags, progress, canUpdate }: Parameters<typeof LotBagDetail>[0] & { progress: AuctionDispatchProgressRow }) {
  const [liveBags, setLiveBags] = useState(initialBags);
  const [under, setUnder] = useState("100");
  const [over, setOver] = useState("100");
  const [reading, setReading] = useState<ScaleReading | null>(null);
  const [pending, setPending] = useState<{ bagNumber: number; reading: ScaleReading; requestId: string } | null>(null);
  const [now, setNow] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [scaleConnected, setScaleConnected] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const latestReading = useRef<ScaleReading | null>(null);
  const lastErrorTone = useRef<string | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 500);
    const adapter = createDispatchScaleAdapter();
    if (adapter) {
      void adapter.connect((frame) => {
        latestReading.current = frame;
        setReading(frame);
        setNow(Date.now());
        setScaleConnected(frame !== null);
      }).catch(() => { latestReading.current = null; setReading(null); setScaleConnected(false); });
    }
    return () => {
      window.clearInterval(timer);
      if (adapter) void adapter.disconnect();
      void audio.current?.close();
    };
  }, []);

  const policy: BagWeightPolicy = liveBags.length > 0 ? {
    targetGrams: liveBags[0].targetGrams,
    underToleranceGrams: liveBags[0].underToleranceGrams,
    overToleranceGrams: liveBags[0].overToleranceGrams,
  } : { targetGrams: kgToGrams(lot.kgPerBag ?? "") ?? 0,
    underToleranceGrams: /^\d+$/.test(under) ? Number(under) : NaN,
    overToleranceGrams: /^\d+$/.test(over) ? Number(over) : NaN };
  const assessment = assessBagWeight(policy, reading, now);

  function tone(success: boolean) {
    if (!audio.current || audio.current.state !== "running") return;
    const oscillator = audio.current.createOscillator();
    const gain = audio.current.createGain();
    oscillator.type = success ? "sine" : "square";
    oscillator.frequency.value = success ? 880 : 220;
    gain.gain.setValueAtTime(0.08, audio.current.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audio.current.currentTime + 0.25);
    oscillator.connect(gain).connect(audio.current.destination);
    oscillator.start();
    oscillator.stop(audio.current.currentTime + 0.3);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  }
  useEffect(() => {
    if (reading && (assessment.status === "underweight" || assessment.status === "overweight")) {
      const key = `${reading.loadId}:${assessment.status}`;
      if (lastErrorTone.current !== key) { lastErrorTone.current = key; tone(false); }
    } else if (assessment.status === "ready" || !reading) lastErrorTone.current = null;
  // A fresh frame is the sound event; time-based assessment updates must stay silent.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading?.id, assessment.status]);

  async function enableSound() {
    try {
      audio.current ??= new AudioContext();
      await audio.current.resume();
      setSoundEnabled(audio.current.state === "running");
      tone(true);
    } catch { showAppToast("Sound is unavailable. Follow the visible weight warnings.", "error"); }
  }

  return <DetailWorkspace
    railAriaLabel="Lots in this dispatch"
    searchAction={{ panelId: "dispatch-bag-lot-search", label: "Find lot" }}
    headerActions={<span className="text-sm font-semibold">Lot details · Invoice {lot.invoiceNo}</span>}
    rail={<DetailSideList resource={{ key: "auction.invoice-overview", params: { dispatchId } }}
      initialRows={lots} columns={LOT_COLUMNS} getId={(row) => row.id} rowLabel={(row) => row.invoiceNo}
      searchPanelId="dispatch-bag-lot-search" emptyMessage="No lots." filteredEmptyMessage="No matching lots."
      sideList={{ href: (row) => `/dashboard/auction/dispatches/${dispatchId}/lots/${row.id}`,
        isActive: (row) => row.id === lot.id, sortColumnKey: "invoiceNo", searchLabel: "Find lot",
        content: (row) => <><p className="font-semibold">{row.invoiceNo}</p><p className="text-sm">{row.grade} · {row.bags ?? "—"} bags</p></> }} />}
  >
    <DetailRecordPanel title="Lot details">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <DetailField label="Invoice" value={lot.invoiceNo} />
        <DetailField label="Catalogue lot" value={lot.lotNo ?? "Not assigned"} />
        <DetailField label="Grade (all bags)" value={liveBags[0]?.grade ?? lot.grade ?? "—"} />
        <DetailField label="Bags" value={liveBags.length || lot.bags || "Not set"} />
        <DetailField label="Target per bag" value={policy.targetGrams ? `${(policy.targetGrams / 1000).toFixed(3)} kg` : "Not set"} />
        <DetailField label="Lot bag checks" value={`${liveBags.filter((bag) => bag.confirmedAt).length} / ${liveBags.length} dispatched`} />
        <DetailField label="Physical dispatch" value={progress.dispatchedAt ? "Dispatched" : progress.status} />
        <DetailField label="All lots" value={`${progress.completedLots} / ${progress.expectedLots} complete`} />
        <DetailField label="Weighing basis" value="Net tea weight; scale must be tared" />
      </div>
    </DetailRecordPanel>
    <EntityList resource={{ key: "auction.dispatch-bags", params: { dispatchId, lotId: lot.id } }}
      initialRows={initialBags} definition={SAVED_BAG_LIST} getId={(bag) => bag.id}
      rowLabel={(bag) => `Bag ${bag.bagNumber}`} emptyMessage="Bag checks have not started."
      onRowsChange={setLiveBags}
      renderMode="matrix" render={({ rows, visibleRows, controls, mutate, refreshing }) => {
        const checked = rows.filter((bag) => bag.confirmedAt).length;
        const savedPolicy = rows[0] ? { targetGrams: rows[0].targetGrams,
          underToleranceGrams: rows[0].underToleranceGrams, overToleranceGrams: rows[0].overToleranceGrams } : policy;
        const currentAssessment = assessBagWeight(savedPolicy, reading, now);
        return <>
          <DetailRecordPanel title="Weight check" description={rows.length > 0
            ? `Accepted range: ${((savedPolicy.targetGrams - savedPolicy.underToleranceGrams) / 1000).toFixed(3)}–${((savedPolicy.targetGrams + savedPolicy.overToleranceGrams) / 1000).toFixed(3)} kg, inclusive. Policy is locked.`
            : "Set whole-gram tolerances before starting this dispatch's bag checks. The same margins apply to every lot."}>
            {rows.length === 0 ? <>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm">Allowed below (g)<input className={DETAIL_FIELD_INPUT_CLASS} type="number" min="0" step="1" value={under} onChange={(event) => setUnder(event.target.value)} /></label>
                <label className="text-sm">Allowed above (g)<input className={DETAIL_FIELD_INPUT_CLASS} type="number" min="0" step="1" value={over} onChange={(event) => setOver(event.target.value)} /></label>
              </div>
              <div className="mt-4"><AppButton disabled={!canUpdate || progress.status !== "invoiced" || refreshing || !/^\d+$/.test(under) || !/^\d+$/.test(over)}
                onClick={() => void mutate(() => startDispatchBagChecks(dispatchId, Number(under), Number(over)))}>
                Start bag checks for dispatch
              </AppButton></div>
            </> : <p className="text-sm">{savedPolicy.underToleranceGrams} g below / {savedPolicy.overToleranceGrams} g above target</p>}
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <AppButton onClick={() => void enableSound()}>{soundEnabled ? "Test sound" : "Enable sounds"}</AppButton>
              <span className="text-sm">{scaleConnected ? "Scale connected" : "No compatible scale connected"}</span>
            </div>
            <p role="status" aria-live="polite" className={`mt-4 rounded-lg p-3 text-sm ${currentAssessment.status === "ready" ? "bg-green-100 text-green-900" : "bg-amber-100 text-amber-950"}`}>
              {reading ? `${(reading.netGrams / 1000).toFixed(3)} kg · ` : ""}{currentAssessment.message}
            </p>
          </DetailRecordPanel>
          <ListSurface title="Bags" description={`${checked} of ${rows.length} dispatched. Saved checks remain after reload.`}>
            <ListSearchPanel columns={SAVED_BAG_COLUMNS} controls={controls} label="Find bag" />
            <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
              {visibleRows.map((bag) => <AppButton key={bag.id}
                disabled={!canUpdate || Boolean(bag.confirmedAt) || currentAssessment.status !== "ready" || !scaleConnected}
                onClick={() => {
                  const frame = latestReading.current;
                  const verdict = assessBagWeight(savedPolicy, frame, Date.now());
                  if (!frame || frame.source !== "scale" || verdict.status !== "ready") {
                    showAppToast(verdict.status === "ready" ? "A connected scale is required." : verdict.message, "error"); tone(false); return;
                  }
                  setPending({ bagNumber: bag.bagNumber, reading: { ...frame }, requestId: crypto.randomUUID() });
                }}
                aria-label={`Bag ${bag.bagNumber}: ${bag.confirmedAt ? "dispatched" : "pending"}`}
                className={`aspect-square h-auto flex-col whitespace-normal border-2 ${bag.confirmedAt ? "border-green-600 bg-green-100 text-green-950 disabled:opacity-100" : "border-stone-300"}`}>
                <span className="text-lg font-bold">Bag {bag.bagNumber}</span>
                <span>{bag.grade}</span>
                <span className="text-xs">{bag.confirmedAt ? `${(Number(bag.measuredGrams) / 1000).toFixed(3)} kg · Dispatched` : "Pending"}</span>
              </AppButton>)}
            </div>
            {visibleRows.length === 0 && rows.length > 0 ? <p className="p-4 text-sm">No bags match these filters.</p> : null}
          </ListSurface>
          <ConfirmationDialog open={pending !== null} title={`Dispatch bag ${pending?.bagNumber ?? ""}?`}
            description={`Confirm ${(pending ? pending.reading.netGrams / 1000 : 0).toFixed(3)} kg of ${lot.grade ?? "tea"}. Readings expire after 5 seconds.`}
            confirmLabel="Yes, dispatch bag" onCancel={() => setPending(null)} onConfirm={() => {
              if (!pending) return;
              const current = latestReading.current;
              if (!current || current.id !== pending.reading.id || current.loadId !== pending.reading.loadId
                || assessBagWeight(savedPolicy, current, Date.now()).status !== "ready") {
                setPending(null); showAppToast("Scale reading changed or expired. Select the bag again.", "error"); tone(false); return;
              }
              const confirmation = pending;
              setPending(null);
              void mutate(() => confirmDispatchBagFromScale(dispatchId, lot.id, confirmation.bagNumber, confirmation.reading, confirmation.requestId),
                { onSuccess: () => { latestReading.current = null; setReading(null); tone(true); } });
            }} />
        </>;
      }} />
  </DetailWorkspace>;
}
