import { afterEach, expect, it, vi } from "vitest";
import { schemaReady, verifyDeploymentEnv } from "../../scripts/verify-deployment-env.mjs";
import { workspaceHost } from "./workspace-host";

const endpoint = "ep-patient-silence-azg78q0i";
const suffix = "c-3.ap-southeast-1.aws.neon.tech";
const auth = `https://${endpoint}.neonauth.${suffix}/neondb/auth`;
const preview = {
  NEXT_PUBLIC_DATA_BACKEND: "neon",
  NEON_DATABASE_URL: `postgresql://${endpoint}.${suffix}/neondb`,
  NEON_AUTH_BASE_URL: auth, NEXT_PUBLIC_NEON_AUTH_BASE_URL: auth,
  NEXT_PUBLIC_NEON_DATA_API_URL: `https://${endpoint}.apirest.${suffix}/neondb/rest/v1`,
};
const node = {
  ...preview, BLM_RUNTIME: "node", BLM_DEPLOYMENT_ENV: "preview", BLM_GIT_REF: "main",
  BLM_PROXY_MODE: "https", NEXT_PUBLIC_SITE_URL: "https://tea.example.test",
};
afterEach(() => vi.unstubAllEnvs());

it("uses the same endpoint pins for Node and Vercel", () => {
  verifyDeploymentEnv(node);
  verifyDeploymentEnv({ ...preview, VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "main" });
  for (const key of Object.keys(node)) expect(() => verifyDeploymentEnv({ ...node, [key]: undefined })).toThrow();
  for (const invalid of [
    { VERCEL_ENV: "preview" }, { BLM_GIT_REF: "blm-cloud-release" }, { NEON_DATABASE_URL: "postgres://localhost/neondb" },
    { BLM_WORKSPACE_HOSTS: '{"other.example.test":"tea"}' }, { NEXT_PUBLIC_SITE_URL: "http://tea.example.test" },
    { NEXT_PUBLIC_NEON_AUTH_BASE_URL: "https://other.example.test/neondb/auth" },
  ]) expect(() => verifyDeploymentEnv({ ...node, ...invalid })).toThrow();
});

it("requires a direct mapped host and matching HTTPS proxy and origin", () => {
  for (const [key, value] of Object.entries(node)) vi.stubEnv(key, value);
  const host = "tea.example.test";
  vi.stubEnv("BLM_WORKSPACE_HOSTS", JSON.stringify({ [host]: "tea" }));
  const headers = { host, "x-forwarded-host": host, "x-forwarded-proto": "https", origin: node.NEXT_PUBLIC_SITE_URL };
  expect(workspaceHost(new Headers(headers))).toEqual({ slug: "tea" });
  for (const override of [
    { host: "other.test" }, { origin: "https://other.test" }, { forwarded: "host=other.test" },
    { "x-forwarded-proto": "http" }, { "x-forwarded-host": "other.test" },
  ] as Record<string, string>[]) expect(workspaceHost(new Headers({ ...headers, ...override }))).toBeNull();
});

it("fails closed when the latest mobile schema is absent or behind the journal", () => {
  for (const latest of [null, undefined, "invalid", "99", Infinity]) expect(schemaReady(latest, { when: 100 })).toBe(false);
  expect(schemaReady("100", { when: 100 })).toBe(true);
  expect(schemaReady("101", undefined)).toBe(false);
});
