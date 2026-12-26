import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { matchesPlatformHost } from "./session";

const host = "preview.example.test";
const hop = 'for="[2001:db8::1]";host=preview.example.test;proto=https';
const headers = { host, "x-forwarded-host": host, "x-forwarded-proto": "https", forwarded: hop };

beforeEach(() => {
  vi.stubEnv("VERCEL", "1");
  vi.stubEnv("BLM_PLATFORM_HOST", host);
});
afterEach(() => vi.unstubAllEnvs());

it("allows the pinned direct host and a matching HTTPS proxy hop", () => {
  expect(matchesPlatformHost(new Headers({ host }))).toBe(true);
  expect(matchesPlatformHost(new Headers(headers))).toBe(true);
  vi.stubEnv("VERCEL", undefined);
  expect(matchesPlatformHost(new Headers(headers))).toBe(false);
});

it("allows Vercel metadata without trusting it to establish identity", () => {
  const forwarded = 'for=192.0.2.1;host=preview.example.test;proto=https;sig=YWJjZA==;exp=1792636621';
  expect(matchesPlatformHost(new Headers({ ...headers, forwarded }))).toBe(true);
  expect(matchesPlatformHost(new Headers({ ...headers, forwarded, host: "other.test" }))).toBe(false);
});

it.each([
  { host: "other.test" },
  { "x-forwarded-host": "other.test" },
  { "x-forwarded-proto": "http" },
  { forwarded: hop.replace(host, "other.test") },
  { forwarded: hop.replace("https", "http") },
  { forwarded: "for=192.0.2.1" },
  { forwarded: hop + ";HOST=" + host },
  { forwarded: hop + ", " + hop },
  { forwarded: hop + ";invalid" },
])("rejects conflicting or ambiguous headers %j", override => {
  expect(matchesPlatformHost(new Headers({ ...headers, ...override }))).toBe(false);
});
