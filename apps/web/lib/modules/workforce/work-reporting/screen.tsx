"use client";

import { useState } from "react";
import { EntityListTabs } from "@/components/entity-list";
import { Report, WorkforceList, decimal } from "@/lib/shared/workforce/lists";
import { groupDays, hours, sum, type PayOptions, type Records } from "@/lib/shared/workforce/model";
import type { Catalog } from "@/lib/shared/workforce/catalog";
import { saveWorkEntry } from "./actions";
import { workColumns } from "./editor";

export function WorkReporting({ initial, catalog, month, payOptions }: { payOptions?: PayOptions | null; initial: Records; catalog: Catalog; month: string }) {
  const [shifts, setShifts] = useState(initial.shifts);
  const columns = workColumns(catalog, initial.employees, shifts, month, payOptions);
  const attendance = initial.employees.flatMap(employee => {
    const own = shifts.filter(shift => shift.worker_id === employee.id);
    const days = groupDays(own).length;
    const total = sum(own, hours);
    return days ? [{ id: employee.id, name: employee.name, days, total: decimal(total), average: decimal(total / days) }] : [];
  });
  return (
    <EntityListTabs tabs={[
      { id: "work", label: "Work entries", content: (
        <WorkforceList kind="shifts" month={month} rows={initial.shifts} columns={columns}
          label={row => `${initial.employees.find(e => e.id === row.worker_id)?.name ?? "Employee"} · ${row.day}`}
          onRowsChange={setShifts} save={(id, data) => saveWorkEntry(month, id, data)} />
      ) },
      { id: "attendance", label: "Attendance overview", content: (
        <Report scope="attendance" rows={attendance}
          columns={{ name: "Employee", days: "Days", total: "Hours", average: "Hours/day" }} />
      ) },
    ]} />
  );
}
