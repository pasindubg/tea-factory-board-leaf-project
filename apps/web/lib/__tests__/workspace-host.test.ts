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

it("accepts the configured preview origin through Vercel for web and mobile", () => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLM_WORKSPACE_HOSTS", undefined);
  vi.stubEnv("BLM_WORKSPACE_SLUG", undefined);
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", "https://preview.example.test");
  const host = "preview.example.test";
  const headers = new Headers({
    host, "x-forwarded-host": host, "x-forwarded-proto": "https",
    forwarded: `for=192.0.2.1;host=${host};proto=https;sig=YWJjZA==;exp=1792636621`,
  });
  expect(workspaceHost(headers)).toEqual({ slug: undefined });
  expect(mobileHost(new Request("https://" + host, { headers }))).toEqual({ slug: undefined });

  vi.stubEnv("BLM_WORKSPACE_HOSTS", JSON.stringify({ [host]: "alpha" }));
  expect(workspaceHost(headers)).toEqual({ slug: "alpha" });
  vi.stubEnv("BLM_WORKSPACE_SLUG", "beta");
  expect(workspaceHost(headers)).toBeNull();
  vi.stubEnv("BLM_WORKSPACE_SLUG", "alpha");
  headers.set("forwarded", "for=192.0.2.1;host=other.test;proto=https");
  expect(workspaceHost(headers)).toBeNull();
  headers.set("forwarded", `host=${host};proto=https`);
  vi.stubEnv("VERCEL", undefined);
  expect(workspaceHost(headers)).toBeNull();
});
