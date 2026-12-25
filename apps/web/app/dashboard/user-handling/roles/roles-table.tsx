"use client";

import Link from "next/link";
import { EntityList, type EntityListColumn } from "@/components/entity-list";
import type { ListDefinition } from "@/components/list-controls";
import type { AccessRoleListRow } from "@/lib/list-resources";
import { CUSTOMIZABLE_BASE_ROLES, ROLE_LABELS } from "@/lib/roles";
import { RolePermissionsMatrix } from "./role-permissions-matrix";
import { createAccessRole, removeAccessRole, renameAccessRole } from "./actions";

const columns: EntityListColumn<AccessRoleListRow>[] = [
  {
    key: "name",
    label: "Role",
    accessor: (row) => row.name,
    sortable: true,
    filter: "text",
    lov: false,
    cellClassName: "font-medium text-stone-900 dark:text-stone-100",
    render: (row) => (
      <div>
        <Link href={`/dashboard/user-handling/roles/${row.id}`} className="text-green-800 hover:underline dark:text-green-300">{row.name}</Link>
        {row.systemRole && <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-600 dark:bg-stone-800 dark:text-stone-300">built-in</span>}
      </div>
    ),
    input: ({ row }) => ({ required: true, locked: row?.systemRole }),
  },
  {
    key: "baseRole",
    minWidth: 230,
    input: ({ row }) => row ? { locked: true } : {
      name: "base_role", required: true, choices: [
        { value: "", label: "Select maximum access" },
        ...CUSTOMIZABLE_BASE_ROLES.map(role => ({ value: role, label: ROLE_LABELS[role] })),
      ],
    },
    label: "Base security level",
    accessor: (row) => ROLE_LABELS[row.baseRole as keyof typeof ROLE_LABELS] ?? row.baseRole,
    sortable: true,
    filter: "select",
    filterOptions: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value: label, label })),
    render: (row) => <span className="capitalize text-stone-600 dark:text-stone-400">{ROLE_LABELS[row.baseRole as keyof typeof ROLE_LABELS] ?? row.baseRole}</span>,
  },
];

const definition = { columns, selectionMode: "single", add: true, edit: true, delete: true } satisfies ListDefinition<AccessRoleListRow>;

export function RolesTable({ initialRows }: { initialRows: AccessRoleListRow[] }) {
  return (
    <EntityList
      resource={{ key: "users.roles" }}
      initialRows={initialRows}
      definition={definition}
      getId={(row) => row.id}
      rowLabel={(row) => row.name}
      title="Factory roles"
      description="Built-in roles are retained and configurable. New roles inherit a safe base security level, then you choose their pages and actions."
      emptyMessage="No roles have been created."
      create={{
        action: createAccessRole,
        label: "New role",
        inline: true,
      }}
      commands={[
        {
          id: "configure-pages",
          label: "Configure pages",
          disabled: ({ selectedRows }) => selectedRows.length !== 1,
          disabledReason: ({ selectedRows }) =>
            selectedRows.length === 1 ? undefined : "Select one role to configure its pages.",
          assistant: {
            title: ({ selectedRows }) => selectedRows[0]?.name ?? "Role",
            description: ({ selectedRows }) => {
              const role = selectedRows[0];
              if (!role) return "";
              const base = ROLE_LABELS[role.baseRole as keyof typeof ROLE_LABELS] ?? role.baseRole;
              return `Base security level: ${base}${role.systemRole ? " · Built-in role" : ""}`;
            },
            widthClass: "w-[min(64rem,calc(100vw-2rem))]",
            render: ({ command }) => {
              const role = command.selectedRows[0];
              return role ? <RolePermissionsMatrix roleId={role.id} initialRows={[]} /> : null;
            },
          },
        },
      ]}
      edit={{
        action: (row, formData) => renameAccessRole(row.id, formData),
        canEdit: true,
        disabledReason: "Built-in role names are fixed.",
        saveLabel: "Save role",
      }}
      canDelete
      deleteAction={{
        action: async (_ids, rows) => {
          const formData = new FormData();
          formData.set("role_id", rows[0]?.id ?? "");
          return removeAccessRole(formData);
        },
        disabled: (rows) => rows.length !== 1 || rows[0].systemRole,
        disabledReason: (rows) => rows[0]?.systemRole ? "Built-in roles are retained for existing users." : undefined,
        title: () => "Remove this role?",
        description: () => "Its page permissions will be removed. Assigned users keep their base security role.",
        confirmLabel: "Remove role",
      }}
    />
  );
}
