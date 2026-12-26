import { expect, it } from "vitest";
import { workTime } from "./work-time";

it.each([
  ["08:38", "05:30"],
  ["08:38", "08:38"],
  ["20:00", "00:00"],
  ["00:00", "00:00"],
  ["24:00", "01:00"],
  ["00:00", "24:01"],
  ["12:60", "13:00"],
  ["", "17:30"],
  ["20:00", ""],
])("rejects invalid or reversed times %s–%s", (start, end) => {
  expect(workTime(start, end, 0)).toHaveProperty("error");
});

it("uses exclusive endpoints with no missing minute", () => {
  expect(workTime("08:38", "17:30", 1)).toEqual({ start_min: 518, duration: 532, unpaid: 1 });
  expect(workTime("20:00", "24:00", 0)).toEqual({ start_min: 1200, duration: 240, unpaid: 0 });
  expect(workTime("00:00", "04:00", 0)).toEqual({ start_min: 0, duration: 240, unpaid: 0 });
  expect(workTime("23:59", "24:00", 0)).toMatchObject({ duration: 1 });
  expect(workTime("00:00", "24:00", 0)).toMatchObject({ duration: 1440 });
});

it.each([-1, 1.5, 60, 61, NaN])("rejects invalid breaks of %s minutes", (unpaid) => {
  expect(workTime("23:00", "24:00", unpaid)).toHaveProperty("error");
});
