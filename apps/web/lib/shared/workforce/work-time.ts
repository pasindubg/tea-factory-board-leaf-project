// 24:00 is an explicit, exclusive endpoint. Native time inputs only cover 00:00–23:59.
export const END_OF_DAY = "24:00";
export const MINUTES_PER_DAY = 1440;

function minutes(value: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return null;
  return Number(value.slice(0, 2)) * 60 + Number(value.slice(3));
}

export function workTime(start: string, end: string, unpaid: number) {
  const start_min = minutes(start);
  const finish = end === END_OF_DAY ? MINUTES_PER_DAY : minutes(end);
  if (start_min === null || finish === null) return { error: "Select both times." } as const;
  const duration = finish - start_min;
  if (duration <= 0) {
    return {
      error: "Time out must be later than time in on the same date. Split work at midnight using End of day.",
    } as const;
  }
  if (!Number.isInteger(unpaid) || unpaid < 0 || unpaid >= duration) {
    return { error: "Enter a break in whole minutes, shorter than the shift." } as const;
  }
  return { start_min, duration, unpaid };
}

export function crossesMidnight(row: { start_min: number; duration: number }) {
  return row.start_min + row.duration > MINUTES_PER_DAY;
}
