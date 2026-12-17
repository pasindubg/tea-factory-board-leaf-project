import { afterEach, expect, it, vi } from "vitest";
import { mobileHost, workspaceHost } from "../workspace-host";
import { createJobClient } from "../jobs/auth";

const runner = vi.hoisted(() => vi.fn());
vi.mock("../neon/job-identity", () => ({ factoryOfUser: async () => "other", jobRunnerToken: runner }));
afterEach(() => vi.unstubAllEnvs());

it("enforces the same explicit host map on web and mobile", () => {
  vi.stubEnv("BLM_WORKSPACE_HOSTS", '{"a.test":"alpha","b.test":"beta"}');
  expect(workspaceHost(new Headers({host:"a.test"}))).toEqual({slug:"alpha"});
  expect(mobileHost(new Request("https://b.test"))).toEqual({slug:"beta"});
  expect(workspaceHost(new Headers({host:"a.test", "x-forwarded-host":"b.test"}))).toBeNull();
  expect(workspaceHost(new Headers({host:"unknown.test"}))).toBeNull();
  vi.stubEnv("BLM_WORKSPACE_HOSTS", "bad");
  expect(workspaceHost(new Headers({host:"a.test"}))).toBeNull();
});

it("stops a reassigned job before obtaining a runner token", async () => {
  await expect(createJobClient("actor", "original")).rejects.toThrow();
  expect(runner).not.toHaveBeenCalled();
});
