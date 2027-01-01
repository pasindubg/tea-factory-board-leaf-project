import { runDryRun } from "./dist/dry-run.js";

// Only the checked-in fixture is used. Invocation payloads cannot select a tenant or source.
export async function handler() {
  const result = runDryRun();
  console.log(JSON.stringify(result));
  return result;
}
