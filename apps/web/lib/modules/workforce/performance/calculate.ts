import { groupDays, hours, sum, type Shift } from "@/lib/shared/workforce/model";
import type { Indicator } from "@/lib/shared/workforce/catalog";

function numeric(row: Shift, field: string | null): number | null {
  if (!field) return null;
  const value = row.measurements[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Each indicator uses only the work entries in its configured activity scope.
 * Missing values are excluded from aggregations, never converted to zero. */
export function calculateIndicator(indicator: Indicator, entries: Shift[]): number | null {
  const rows = entries.filter(row => !indicator.activity_id || row.activity_id === indicator.activity_id);
  if (!rows.length) return null;
  const readings = rows.flatMap(row => {
    const value = numeric(row, indicator.field_id);
    return value === null ? [] : [{ row, value }];
  });
  const pairs = readings.flatMap(({ row, value }) => {
    const second = numeric(row, indicator.second_field_id);
    return second === null ? [] : [{ value, second }];
  });
  const total = sum(readings, reading => reading.value);
  const denominator = sum(pairs, pair => pair.second);
  const product = sum(pairs, pair => pair.value * pair.second);
  const divide = (a: number, b: number) => b ? a / b : null;
  let result: number | null = null;
  switch (indicator.operation) {
    case "Hours": result = sum(rows, hours); break;
    case "Days": result = groupDays(rows).length; break;
    case "Count": result = rows.length; break;
    case "Sum": result = readings.length ? total : null; break;
    case "Average": result = divide(total, readings.length); break;
    case "PerHour": result = readings.length ? divide(total, sum(readings, reading => hours(reading.row))) : null; break;
    case "PerDay": result = readings.length ? divide(total, groupDays(readings.map(reading => reading.row)).length) : null; break;
    case "Ratio": result = pairs.length ? divide(sum(pairs, pair => pair.value), denominator) : null; break;
    case "ProductSum": result = pairs.length ? product : null; break;
    case "WeightedAverage": result = pairs.length ? divide(product, denominator) : null; break;
    case "PassRate": {
      const observed = rows.map(row => indicator.field_id ? row.measurements[indicator.field_id] : undefined)
        .filter((value): value is boolean => typeof value === "boolean");
      result = divide(observed.filter(Boolean).length, observed.length);
      break;
    }
  }
  const scaled = result === null ? null : result * Number(indicator.factor);
  return scaled != null && Number.isFinite(scaled) ? scaled : null;
}
