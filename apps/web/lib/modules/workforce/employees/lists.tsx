"use client";

import { eligiblePayTypes, payChoices, payLabel } from "@/lib/shared/workforce/pay-options";
import { choice, activeColumn, reference, WorkforceList } from "@/lib/shared/workforce/lists";
import type { Employee, EmployeeType, PayType, PayOptions } from "@/lib/shared/workforce/model";
import type { Catalog } from "@/lib/shared/workforce/catalog";
import { saveEmployee, saveEmployeeType, savePayType } from "./actions";

export function EmployeeTypes({ types, month }: { types: EmployeeType[]; month: string }) {
  return (
    <WorkforceList kind="types" month={month} rows={types} label={row => row.name}
      columns={[
        { key: "name", label: "Type name", accessor: row => row.name, minWidth: 250,
          input: { required: true, maxLength: 100 } },
        activeColumn<EmployeeType>(),
      ]}
      save={saveEmployeeType}
    />
  );
}

export function PayTypes({ types, month }: { types: PayType[]; month: string }) {
  return <WorkforceList kind="payTypes" month={month} rows={types} label={row => row.name}
    columns={[
      { key: "name", label: "Pay type", accessor: row => row.name, minWidth: 240, input: { required: true, maxLength: 80 } },
      choice<PayType>("basis", "Calculation", ["Daily","Hourly","Ledger"], row => row.basis, "Daily", true),
      activeColumn<PayType>(),
    ]} save={savePayType} />;
}

export function Employees({ employees, types, catalog, month, payOptions }: {
  payOptions?: PayOptions | null;
  employees: Employee[]; types: EmployeeType[]; catalog: Catalog; month: string;
}) {
  const lookup = reference<Employee>;
  return (
    <WorkforceList kind="employees" month={month} rows={employees} label={row => row.name}
      columns={[
        { key: "code", label: "Employee no.", accessor: row => row.code, minWidth: 155, input: { maxLength: 50 } },
        { key: "name", label: "Employee name", accessor: row => row.name, minWidth: 220,
          input: { required: true, maxLength: 100 } },
        lookup("type_id", "Employee type", "workforce.types", types, row => row.type_id, { required: true, track: true }),
        { key: "pay_type_id", draftPosition: () => payOptions ? 1 : null, label: "Default pay type", minWidth: 215,
          accessor: row => payLabel(payOptions?.payTypes ?? [], row.pay_type_id) ?? "Automatic",
          input: ({row, changes}) => {
            if (!payOptions) return null;
            const type = changes.type_id ?? row?.type_id;
            const options = eligiblePayTypes(payOptions.payTypes, payOptions.assignments, row?.id, type, payOptions.today);
            return { resetKey: type ?? "", value: payLabel(options, row?.pay_type_id) ? row?.pay_type_id ?? "" : "",
              choices: [{value:"", label:"Automatic"}, ...payChoices(options)],
              hint: !type ? "Select employee type first" : !options.length ? "No applicable rule today" : "Used for new work days" };
          } },
        lookup("employment_type_id", "Employment type", "workforce.employment-types",
          catalog["employment-types"], row => row.employment_type_id),
        lookup("department_id", "Department", "workforce.departments", catalog.departments, row => row.department_id),
        lookup("designation_id", "Designation", "workforce.designations", catalog.designations, row => row.designation_id),
        lookup("location_id", "Work location", "workforce.locations", catalog.locations, row => row.location_id),
        { key: "joined_on", label: "Joined on", accessor: row => row.joined_on, searchInput: "date",
          minWidth: 185, input: { type: "date" } },
        activeColumn<Employee>(),
      ]}
      save={saveEmployee}
    />
  );
}
