import { runLive } from "./dist/automation.js";

// A scheduler event carries no authority and cannot select a business or program.
export async function handler() {
  const result = await runLive();
  console.log(JSON.stringify(result));
  return result;
}
