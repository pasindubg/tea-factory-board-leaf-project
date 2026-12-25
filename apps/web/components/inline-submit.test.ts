import { expect, it, vi } from "vitest";
import { createInlineSubmit } from "./inline-submit";

it("submits only once until the first save settles, then allows another save", async () => {
  const busy = vi.fn();
  const submit = createInlineSubmit(busy);
  let finish!: () => void;
  const save = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
  const first = submit(save);
  await submit(save);
  expect(save).toHaveBeenCalledTimes(1);
  expect(busy.mock.calls).toEqual([[true]]);
  finish();
  await first;
  expect(busy).toHaveBeenLastCalledWith(false);
  const retry = submit(save);
  expect(save).toHaveBeenCalledTimes(2);
  finish();
  await retry;
});

it("allows correction after a failed submission", async () => {
  const submit = createInlineSubmit(() => {});
  await expect(submit(async () => { throw new Error("failed"); })).rejects.toThrow("failed");
  const retry = vi.fn(async () => {});
  await submit(retry);
  expect(retry).toHaveBeenCalledOnce();
});
