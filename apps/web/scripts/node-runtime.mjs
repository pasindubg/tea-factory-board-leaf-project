// Opt-in Node adapter. Run from either Next app. Never run the Vercel migrator.
import { readFileSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { basename } from "node:path";
import { verifyDeploymentEnv } from "./verify-deployment-env.mjs";

const command = process.argv[2];
const env = process.env;
if (env.BLM_RUNTIME !== "node" || !["build", "start"].includes(command)) throw new Error("Invalid Node command.");
verifyDeploymentEnv(env);
// Next inlines public origins at compile time. A valid production runtime
// cannot make a preview bundle safe to serve.
const stamp = JSON.stringify([env.BLM_DEPLOYMENT_ENV, env.NEXT_PUBLIC_SITE_URL,
  env.NEXT_PUBLIC_NEON_AUTH_BASE_URL, env.NEXT_PUBLIC_NEON_DATA_API_URL]);
const stampPath = ".next/blm-node-target.json";
if (command === "start" && readFileSync(stampPath, "utf8") !== stamp) {
  throw new Error("Rebuild the Node artifact for the configured target.");
}
if (command === "start" && basename(process.cwd()) === "mobile-api") {
  await import("../../mobile-api/scripts/check-deployment.mjs");
}
const port = env.PORT ?? "3000";
const host = env.BLM_BIND_HOST ?? "127.0.0.1";
if (!/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535 || !["127.0.0.1", "0.0.0.0"].includes(host)) {
  throw new Error("Invalid listen address.");
}
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const child = command === "build"
  ? spawn("pnpm", ["run", "build"], { stdio: "inherit" })
  : spawn(process.execPath, [next, "start", "-H", host, "-p", port], { stdio: "inherit", env: { ...env, TZ: "Asia/Colombo" } });
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill(signal));
child.once("exit", code => {
  if (code === 0 && command === "build") writeFileSync(stampPath, stamp);
  process.exitCode = code ?? 1;
});
