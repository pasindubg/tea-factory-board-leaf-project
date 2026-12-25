"use client";

import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { SentMessageListRow } from "@/lib/list-resources";
import { sendMessage } from "./actions";
import { formatDateTime } from "@/lib/dates";

type SupplierOption = { id: string; name: string };

function definition(suppliers: SupplierOption[]) {
  const columns: EntityListColumn<SentMessageListRow>[] = [
    { key: "title", minWidth: 240, input: { required: true, maxLength: 120 }, label: "Title", accessor: (row) => row.title, sortable: true, filter: "text", render: (row) => <span className="font-medium text-stone-900 dark:text-stone-100">{row.title}</span> },
    { key: "recipient", minWidth: 240, input: { name: "target", required: true, choices: [
      { value: "", label: "Select recipient" },
      { value: "all", label: "All suppliers (broadcast)" },
      ...suppliers.map(supplier => ({ value: supplier.id, label: supplier.name })),
    ] }, label: "Recipient", accessor: (row) => row.recipient, sortable: true, filter: "select", render: (row) => <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-600 dark:bg-stone-800 dark:text-stone-300">{row.recipient}</span> },
    { key: "body", minWidth: 350, input: { type: "textarea", required: true }, label: "Message", accessor: (row) => row.body, sortable: true, filter: "text", lov: false, cellClassName: "max-w-xl whitespace-pre-wrap text-stone-600 dark:text-stone-300" },
    { key: "sentAt", label: "Sent", accessor: (row) => row.sentAt, sortable: true, searchInput: "date", cellClassName: "whitespace-nowrap text-xs text-stone-500 dark:text-stone-400", render: (row) => formatDateTime(row.sentAt) },
  ];
  return {
    columns,
    selectionMode: "single",
    add: true,
    edit: false,
    delete: false,
  } as const;
}

export function MessagesList({
  initialRows,
  suppliers,
}: {
  initialRows: SentMessageListRow[];
  suppliers: SupplierOption[];
}) {

  return (
    <EntityList
      resource={{ key: "communications.sent-messages" }}
      initialRows={initialRows}
      definition={definition(suppliers)}
      getId={(row) => row.id}
      rowLabel={(row) => row.title}
      title="Recent messages"
      description="Messages already delivered to the customer field app."
      emptyMessage="No messages sent yet."
      create={{
        action: sendMessage,
        label: "New message",
        inline: true,
        disabledReason: "Finish composing the current message first.",
        saveLabel: "Send message",
      }}
    />
  );
}
