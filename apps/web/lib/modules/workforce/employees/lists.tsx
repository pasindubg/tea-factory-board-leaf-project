"use client";

import { activeColumn, reference, WorkforceList } from "@/lib/shared/workforce/lists";
import type { Employee, EmployeeType } from "@/lib/shared/workforce/model";
import type { Catalog } from "@/lib/shared/workforce/catalog";
import { saveEmployee, saveEmployeeType } from "./actions";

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

export function Employees({ employees, types, catalog, month }: {
  employees: Employee[]; types: EmployeeType[]; catalog: Catalog; month: string;
}) {
  const lookup = reference<Employee>;
  return (
    <WorkforceList kind="employees" month={month} rows={employees} label={row => row.name}
      columns={[
        { key: "code", label: "Employee no.", accessor: row => row.code, minWidth: 155, input: { maxLength: 50 } },
        { key: "name", label: "Employee name", accessor: row => row.name, minWidth: 220,
          input: { required: true, maxLength: 100 } },
        lookup("type_id", "Employee type", "workforce.types", types, row => row.type_id, { required: true }),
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
