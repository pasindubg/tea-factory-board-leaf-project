#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

output="$(mktemp -d "${TMPDIR:-/tmp}/blm-lambda.XXXXXXXX")"
mkdir -p "$output/package"/{dist,fixtures,node_modules}
cp lambda/index.mjs package.json "$output/package/"
cp dist/{dry-run,contracts,observations}.js "$output/package/dist/"
cp fixtures/plan.json "$output/package/fixtures/"
cp -RL "$(node -p 'require("node:path").dirname(require.resolve("zod/package.json"))')" "$output/package/node_modules/zod"

cd "$output/package"
zip -q -X -r ../worker.zip index.mjs package.json dist fixtures node_modules
unzip -q ../worker.zip -d ../verify
cd ../verify
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { handler } from "./index.mjs";
const expected = { synthetic: true, dryRun: true, stove: 1, trough: 2 };
assert.deepEqual(await handler({}), expected);
assert.deepEqual(await handler({ live: true, factory_id: "ignored" }), expected);
JS
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "archive=$output/worker.zip" >> "$GITHUB_OUTPUT"
fi
echo "Verified $output/worker.zip"
