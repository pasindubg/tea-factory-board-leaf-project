#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

output="$(mktemp -d "${TMPDIR:-/tmp}/blm-automations.XXXXXXXX")"
mkdir -p "$output/package"/{dist,node_modules}
cp lambda/production.mjs "$output/package/index.mjs"
cp package.json "$output/package/"
cp dist/{automation,gltea-dom,gltea-history,gltea-http,contracts,observations}.js "$output/package/dist/"
for dependency in postgres zod parse5 entities tough-cookie tldts tldts-core; do
  cp -RL "../../node_modules/$dependency" "$output/package/node_modules/"
done
cd "$output/package"
zip -q -X -r ../automations.zip index.mjs package.json dist node_modules
unzip -q ../automations.zip -d ../verify
cd ../verify
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import { handler } from "./index.mjs";
delete process.env.BLM_AUTOMATION_MODE;
assert.deepEqual(await handler({live:true,factory_id:"ignored"}),{status:"disabled"});
JS
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  echo "archive=$output/automations.zip" >> "$GITHUB_OUTPUT"
fi
echo "Verified $output/automations.zip"
