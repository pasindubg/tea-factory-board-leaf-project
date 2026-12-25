"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import { createBrokerRate, deleteBrokerRate, updateBrokerRate } from "@/lib/modules/auction/actions";

export type RateRow = {
  id: string;
  brokerId: string;
  broker: string;
  effectiveFrom: string;
  brokeragePct: number;
  insurancePerKg: number;
  handlingPerKg: number;
  eplatformPerKg: number;
  publicSaleExPerLot: number;
  documentationPerLot: number;
  govtReliefLoan: number;
  chargesVatPct: number;
  proceedsVatPct: number;
};

type BrokerOption = { id: string; name: string };

function rateColumn(
  key: Exclude<keyof RateRow, "id" | "broker" | "brokerId" | "effectiveFrom">,
  name: string, label: string, initial = 0, decimals = 2, suffix = "",
): EntityListColumn<RateRow> {
  return {
    key, label, accessor: row => row[key], sortable: true, searchInput: "number",
    headerClassName: "text-right", cellClassName: "text-right tabular-nums",
    render: row => row[key].toFixed(decimals) + suffix,
    input: ({ row }) => ({ name, type: "number", min: 0, step: "any", value: row?.[key] ?? initial }),
  };
}

function rateColumns(brokers: BrokerOption[]): EntityListColumn<RateRow>[] {
  return [
    { key: "broker", label: "Broker", accessor: row => row.broker, sortable: true, filter: "select", cellClassName: "font-medium",
      lovValue: row => row.brokerId, input: { name: "broker_id", required: true,
        options: brokers.map(broker => ({ value: broker.id, label: broker.name })) } },
    { key: "effectiveFrom", label: "Effective", accessor: row => row.effectiveFrom, sortable: true, searchInput: "date", minWidth: 185,
      input: ({ row }) => ({ name: "effective_from", type: "date", required: true, value: row?.effectiveFrom ?? new Date().toISOString().slice(0, 10) }) },
    rateColumn("brokeragePct", "brokerage_pct", "Brokerage %", 1, 3, "%"),
    rateColumn("insurancePerKg", "insurance_per_kg", "Insurance /kg", 0, 4),
    rateColumn("chargesVatPct", "charges_vat_pct", "Charges VAT %", 18, 2, "%"),
    rateColumn("handlingPerKg", "handling_per_kg", "Handling /kg", 0, 4),
    rateColumn("eplatformPerKg", "eplatform_per_kg", "e-Platform /kg", 0, 4),
    rateColumn("publicSaleExPerLot", "public_sale_ex_per_lot", "Public sale ex. /lot"),
    rateColumn("documentationPerLot", "documentation_per_lot", "Documentation /lot"),
    rateColumn("govtReliefLoan", "govt_relief_loan", "Govt relief loan"),
    rateColumn("proceedsVatPct", "proceeds_vat_pct", "Proceeds VAT %", 18, 2, "%"),
  ];
}

export function RatesTable({ rows, brokers, isOwner }: { rows: RateRow[]; brokers: BrokerOption[]; isOwner: boolean }) {
  return (
    <EntityList
      resource={{ key: "auction.broker-rates" }}
      initialRows={rows}
      definition={{ columns: rateColumns(brokers), selectionMode: "single", add: true, edit: true, delete: true }}
      getId={(row) => row.id}
      rowLabel={(row) => `${row.broker} rate card`}
      title="Broker rate cards"
      emptyMessage="No rate cards yet — add one so settlements can be computed."
      canCreate={isOwner}
      create={{
        action: createBrokerRate,
        label: "New rate card",
        inline: true,
        disabledReason: isOwner ? "Finish the current rate card change first." : "Only the owner can add rate cards.",
      }}
      edit={{
        canEdit: isOwner,
        label: "Edit",
        action: (row, formData) => updateBrokerRate(row.id, formData),
      }}
      canDelete={isOwner}
      deleteAction={{
        action: async (ids) => deleteBrokerRate(ids[0]),
        title: () => "Delete rate card?",
        description: () => "This rate card will be permanently removed. If another record uses it, deletion will be blocked with the dependent record type.",
      }}
    />
  );
}
