# Dispatch lot bags — implementation handoff

## Copy this prompt to the next model

Complete the remaining milestones in `docs/DISPATCH_BAG_CHECK_HANDOFF.md` in
`/Users/pasindu/Desktop/board-leaf-project`. Read the repository AGENTS.md and
required skills first, then inspect the existing foundation listed below.
Preserve the current uncommitted changes. Do not commit, push, create a branch,
deploy, or migrate a production database unless I explicitly request it.

Start with the remaining M4 scale adapter after obtaining the device details,
then finish the M3 browser gate and M5 rollout checks. Keep changes small and
reuse the existing framework. Update the completion ledger with exact checks
and remaining blockers. Do not represent the simulator as a connected scale:
the legacy preview never writes, while controlled dispatches already have a
persisted confirmation action that accepts only `source: "scale"`. Ask for the scale model,
connection, protocol/sample frames, browser/OS and gross-versus-net basis
before implementing its real adapter. Missing hardware information must not
block database, transaction, UI integration or automated testing work.

## Intended behavior

Dispatch Handling → physical dispatch → select an invoice lot → **Lot details**.
The page has a details group above a responsive grid of numbered bag squares.
A lot contains one tea grade and a uniform target weight per bag. Usually
10–15 bags, but use the actual positive integer `bags` count, never a fixed ten.
Example: BOPF, 10 bags, 32 kg each. Bags inherit grade and target from the lot;
they must not independently change the lot's grade or accounting weights.

Workers put one bag on a scale. The app receives a stable reading automatically.
An authorized user sets separate allowed-under and allowed-over tolerances in
whole grams. For 32 kg, -100 g/+150 g means **31.900–32.150 kg inclusive** passes.
Outside either boundary: visible warning/error and an error sound; confirmation
is blocked. Inside: click the numbered square, review weight and bag number,
choose Yes, then show that bag as dispatched and play a success sound **after
the database commits**. Cancel changes nothing. A stale or unstable reading
cannot pass, even if it was good when the confirmation dialog opened.

The final bag automatically completes its physical lot. The final physical lot
automatically completes its physical dispatch. Empty sets never complete.
Progress must survive reloads and agree across workers/devices.

Interpretation used by the foundation: the tolerance is the grace area. There
is one acceptance band, not a second warning band that silently permits an
invalid bag. Preview tolerances of 100 g are demonstration values only, not an
approved production standard. No manual weight override is authorized by this
spec. Confirm whether the scale is tared or emits gross weight before hardware
integration; comparing gross bag weight with net tea target is incorrect.

## Completion ledger (2026-09-24)

| Milestone | Status |
|---|---|
| M0: reusable rules, route, bag grid and simulator | Implemented; authenticated visual walkthrough pending |
| M1: persistent manifest, bags, policy and audit model | Implemented in migrations 0078–0081 on development-01; rollback-only DB tests pass |
| M2: atomic authenticated confirmation and completion | Implemented with SECURITY INVOKER RPC and database guards; rollback-only DB tests pass; concurrent-worker test pending |
| M3: persisted page, resources, opt-in, server actions and progress | Implemented; web tests/typecheck/lint pass; authenticated browser walkthrough and Data API schema-cache verification pending |
| M4: actual scale adapter | Blocked on hardware model, interface, sample frames and net/tare basis; adapter factory intentionally returns null |
| M5: end-to-end acceptance and rollout | Development database verification partial; hardware and browser acceptance pending; preview/production untouched |

The legacy preview stores confirmations only in React state and never changes
real lot or dispatch status. Controlled dispatches use the persisted manifest,
bag action and authoritative resource refresh. New dispatches default to
`legacy` while hardware integration is pending; an authorized user can opt in
before departure. Historical dispatches were backfilled as `legacy` without
inventing checked bags. Once enabled, controlled mode cannot be reversed.

## Existing foundation and integration points

- `apps/web/lib/dispatch-bags.ts`: integer-gram parsing, policy validation,
  reading/adapter contracts, acceptance checks, immutable confirmation,
  duplicate-load rejection and full-manifest completion predicates.
- `apps/web/lib/__tests__/dispatch-bags.test.ts`: boundaries, invalid inputs,
  expiry, stability, duplicate loads, snapshotting, unusual counts and progress.
- `apps/web/lib/__tests__/dispatch-bag-route.test.ts`: page gate runs before
  data loading, missing/out-of-dispatch lot rejection and read-error handling.
  These are mocked access-path tests, not proof of live RLS.
- `apps/web/app/dashboard/auction/dispatches/lot-bag-detail.tsx`: shared
  `DetailWorkspace`/`DetailRecordPanel`, resource-backed lot rail, legacy
  simulator, persisted `EntityList.renderMode="matrix"` bag grid, server
  actions, shared confirmation dialog and opt-in Web Audio sounds.
- `apps/web/lib/dispatch-scale-adapter.ts`: intentionally null factory. Replace
  only after a verified real protocol; never return the simulator here.
- `apps/web/app/dashboard/auction/dispatches/bag-actions.ts`: enable, initialize
  and confirm through page-permission-gated RPCs. Simulated frames are rejected.
- `packages/db/drizzle/0078_living_scorpion.sql` through
  `0081_wooden_kree.sql`: manifest, numbered bags, append-only audit events,
  RLS, freeze guards, atomic confirmation and safe opt-in default.
- `packages/db/src/verify-dispatch-bags-neon.ts`: host-pinned, rollback-only
  development branch exercise of tenant isolation, mode, manifest, margins,
  replay protection, audit and automatic completion.
- `apps/web/app/dashboard/auction/dispatches/[dispatchId]/lots/[lotId]/page.tsx`:
  server page gated by `auction-dispatch-lot-detail`; loads the existing scoped
  `auction.invoice-overview` resource and rejects a lot outside that dispatch.
- `dispatches/dispatch-detail-lists.tsx`: selection toolbar **Lot details**
  command; available with exactly one selected lot.
- `apps/web/lib/roles.ts`: new dynamic page belongs to Dispatch Handling and
  inherits physical-dispatch default roles. Existing custom roles need an
  explicit grant to the new page. Do not silently broaden permissions to all
  workers; use the registry and owner-configured roles for production access.
- `apps/web/lib/list-resources.ts`, `list-resource-registry.ts`:
  register new bag resources here; no entity-specific refresh actions.
- `apps/web/lib/tenant-data.ts`: tenant table allowlist; all application reads
  and writes go through the client returned by the authenticated page gate.
- `packages/db/src/schema/auction-lots.ts`: physical invoice lot currently has
  `bags`, `kg_per_bag`, grade, `sale_id`, and auction lifecycle `state`.
- `packages/db/src/schema/auction-sales.ts`: dispatch invoices;
  `bundled_dispatch_id` links each invoice to its physical dispatch.
- `packages/db/src/schema/auction-bundled-dispatches.ts`: physical dispatches.
- `packages/db/drizzle/0075_auction_lot_sale_views.sql`: sale read models.
  The dispatch invoice-overview resource excludes later-sale history rows by
  comparing assigned sale with dispatch sale. This is a presentation filter;
  do not assume it is a permanent physical manifest.
- `auction/_actions/bundled-dispatches.ts`: `markDispatchDispatched`,
  `syncBundledDispatchStatus`, and dispatch/invoice transitions. Inspect exact
  current names before editing. `auction/dispatch-status.ts` derives dispatch
  status, preserving received/catalogued precedence over dispatched.
- `auction/_actions/lots.ts`, `_actions/invoices.ts` and related import/lineage
  actions: inspect all edits/moves/deletes that might invalidate a manifest.

**Current backend caveat:** `docs/ENVIRONMENT_CHANGES.md` describes the Neon
cutover. The `.env` inspected for this task selects Neon even though legacy
Supabase URLs and `DATABASE_URL` point to localhost. The client variable named
`supabase` does not prove the runtime backend is Supabase. Inspect
`lib/profile.ts`, `lib/db/*`, `lib/neon/*`, `packages/db/neon/003_request_identity.sql`
and current migration scripts before further persistence work. On Neon the
migrator rewrites migration `auth.uid()` calls to `public.request_uid()`; the
development branch's live `confirm_dispatch_bag` was checked after migration.
Use appropriate Neon skills where relevant. Never repoint legacy migration
commands at production or use an owner connection for tenant operations.

The M1–M3 sections below retain the original acceptance criteria for review.
The ledger above records implementation status; an unchecked gate does not
become complete merely because the code exists.

## M1 — data model and manifest

Create Drizzle definitions and a reviewed migration through the repository's
actual migration workflow, including its journal. Do not create an unused
parallel Supabase migration history. A schema blueprint follows; choose final
names once, then use them consistently:

1. `auction_dispatch_lot_checks`: one physical manifest entry per lot and
   physical dispatch. Fields: UUID id, factory_id, bundled_dispatch_id,
   physical_lot_id, expected_bags, target_grams, under_tolerance_grams,
   over_tolerance_grams, weighing basis/tare if needed, policy_version,
   started_at, completed_at, revision. Materialize this manifest when bag
   checking is enabled. Store or reference an immutable grade snapshot for
   audit. It owns the policy snapshot; ordinary UI bags inherit it.
2. `auction_dispatch_bags`: UUID id, factory_id, check_id, bag_number,
   measured_net_grams, confirmed_at, confirmed_by, reading/device/load identity,
   policy_version and request/idempotency key. Pending bags have null measured
   and confirmation fields. Add checks preventing partial confirmations,
   nonpositive measured weights and out-of-range/duplicate bag numbers.
3. Append-only audit events (reuse the existing audit convention): accepted
   checks, policy/manifest initialization and explicit corrections, including
   actor, timestamp, reason and measurement/policy snapshots. Preserve raw
   weight, unit, tare and protocol status if available from the real scale.
4. Physical dispatch opt-in/mode distinguishes historical legacy dispatches
   from new ones requiring bag verification. Never backfill historical bags
   as "checked" merely because their parent status is dispatched or sold.

Use integer grams (safe integer ranges) or exact numeric values, never floating
point SQL weight columns. Include non-null factory_id, factory FK/index, RLS
USING + WITH CHECK in the same migration, and explicit minimal grants. All
parent relationships need tenant-composite FKs; create the referenced composite
unique indexes first. Confirmed bag/audit history must block deletion of its
manifest/lot: restrictive FKs, not an unconditional cascading history wipe.
Delete behavior must align with `deleteTenantRow` and friendly dependency errors.

Reject mutations that change bag count, grade, weight, invoice/dispatch membership
or lineage after checking starts unless an explicit audited correction workflow
is implemented. The simplest first version locks these changes server-side.
Do not manufacture extra physical bags for re-print or skipped-sale children:
follow both distinct lineage links to the physical stock identity. Actual new
physical dispatch and auction carry-forward are different events. Enabling
checking should be restricted to an eligible pre-departure dispatch, with
nonempty confirmed invoice/lot data and valid target/count values.

Gate: migration succeeds on a verified development/test target; constraints,
RLS, same-factory FKs, read-only/denied permissions, malicious factory_id,
cross-tenant lot/check IDs and restrictive deletes are exercised against DB.

## M2 — atomic confirmation and completion

Implement an entity-specific server action gated by
`requirePagePermission("auction-dispatch-lot-detail", "update")`. Obtain actor
and factory from the authenticated profile. The browser sends identifiers,
request id and captured reading, never authoritative policy, actor, tenant or
completion counts. Load stored target/tolerances and manifest on the server.
Reject simulated readings in production. A browser-connected scale is not
cryptographically trusted evidence: document that limitation; a trusted local
bridge with authenticated server capture is required if tamper-resistant weight
attestation is part of the product requirement.

Use **one transaction**, via an audited SECURITY INVOKER RPC or the established
session-scoped transactional backend. Do not chain separate REST bag, lot and
dispatch updates: partial success and last-bag races would corrupt progress.
Do not resolve permission errors with SECURITY DEFINER/service/admin access.
Validate page/role permission at the DB/RPC boundary as well where a function is
directly callable, and prevent direct table writes from bypassing its invariants.

Transaction order:

1. Authenticate; validate tenant, actor permission, dispatch membership and mode.
2. Lock physical dispatch, manifest entry and bag in a consistent order. Manifest
   changes must use the same lock protocol. Serializing by dispatch is adequate
   initially and prevents concurrent final-bag decisions from missing each other.
3. Handle duplicate request IDs idempotently. A retry returns the original
   outcome; a conflicting second weight for an already-confirmed bag is rejected.
4. Validate immutable stored policy/revision, positive exact grams, device/session
   identity, stable status, freshness and gross/tare basis. Server receipt time
   must bound freshness; do not trust a browser timestamp as sole proof.
5. Enforce distinct physical loads across **all lots in the dispatch/device
   session**, not just the current page. Add an appropriate unique constraint.
   A new frame id on the same loaded bag is not a new physical load.
6. Persist confirmation + audit. Compute completion from the full frozen
   manifest, exact expected bag counts and nonempty sets. Mark only its physical
   lot's dispatch check completed; **never set auction_lots.state='dispatched'**.
7. When every physical lot is complete, set dispatch `dispatched_at` and derive
   status with the existing received/catalogued precedence. Do not change broker
   invoice status, GRN, ACK, sale valuation, sold state or financial quantities.
8. Return authoritative bag/lot/dispatch progress and commit all-or-nothing.

The existing manual "Mark as dispatched" action must reject incomplete checks
for bag-controlled dispatches. Preserve legacy behavior only for explicitly
legacy dispatches. Protect every alternate bulk/status/import path too. A
network failure leaves the square pending until an idempotent retry/refetch
proves that its transaction committed. Corrections require audit and coherent
parent state; do not add a casual "uncheck" button over completed dispatches.

Gate: two workers confirming the same bag; two workers confirming final bags;
retry after unknown network outcome; invalid/stale/unstable readings; replay
across lots; changed manifest/policy; empty dispatch; attempted manual bypass;
later received/catalogued state; and transaction rollback after injected failure.

## M3 — persisted UI

Register a typed opaque bag resource with parsed `{dispatchId, lotId}` context.
The registry authenticates, authorizes and verifies membership through the
scoped session client. Replace local simulator confirmation with the real action
and `ListMutationResult`; use framework mutation and resource-local invalidation
for bag grid, lot summary and dispatch summary. Update detail summaries from
authoritative action/resource data; do not rely on route reloads to repair them.

Keep the matrix rendering exception and framework search/selection controls.
Keep lot details discoverable from the physical dispatch selection toolbar.
Reflect actual permissions in policy editors and confirm commands; new custom
roles remain fail-closed. Keep confirmation labelled with bag number, grade,
target/range, captured weight and timestamp. Disable duplicate submission while
saving. Revalidate on Yes; announce warnings and progress accessibly. Retain a
separate explicitly labelled development-only simulator; it must not persist
as a real scale. Do not assume the preview's 1,000-bag rendering guard is a
business cap; paginate/virtualize the matrix if needed.

Gate: persisted counts survive reload, selected bag updates only after success,
filtering does not change completion, reconnect/refetch agrees with another
worker, read-only permissions remove mutation controls, all visual states are
checked in an authenticated browser including narrow layout and keyboard use.

## M4 — scale adapter

Gather scale make/model, interface, serial settings or service endpoint,
representative stable/unstable/negative/overload frames, unit/resolution, tare
behavior, intended OS/browser and whether the scale streams or needs polling.
Implement **one verified protocol** against `BagScaleAdapter`, not a guessed
generic parser. USB may be serial, HID, or vendor-specific; Bluetooth may be
BLE or classic serial. Select the transport only after verifying the device.

Normalize complete frames to net integer grams; handle fragmented/multiple
frames, kg/g conversions, explicit stable/overload flags, disconnection,
unsupported units, malformed data and stale frames. Clear the reading on error
or disconnect. Establish a new load only after stable removal/near-zero, with
debounce appropriate to the real scale. Reconnection must not reset load history
and permit the same bag to be reused. Pass raw protocol/device status to server
capture where supported. No offline dispatch confirmations in the initial release.

Manage connect/disconnect lifecycle and port cleanup. Request transport access
from an explicit worker Connect action. Enable/resume audio from a user gesture;
show sound-unavailable state without suppressing visible warnings. Rate-limit
streaming error tones so an invalid continuous reading does not beep every frame.

Gate: protocol fixture tests plus a real scale test with known reference weights,
return-to-zero/load cycles, wrong units, overload, unplug/replug and connection loss.

## M5 — acceptance and rollout

Run web tests/typecheck/lint, DB typecheck, applicable RLS/auth and tenant-invariant
gates against the verified backend. Confirm live constraints using read-only
queries. Review the final migration and grant list. Use a disposable development
dispatch: BOPF, 10 × 32 kg, asymmetric 100/150 g grace; test exact boundaries and
one gram outside, an unusual 17-bag lot, zero/missing count, two concurrent workers,
late retries and completing the final bag of the final lot. Verify received or
catalogued dispatches cannot regress. Verify re-print/skipped-sale histories do
not add physical packages and locked manifests cannot be moved/edited away.

Do not deploy or touch production without explicit authorization. Keep the old
workflow for designated legacy dispatches while rolling bag verification out to
new controlled dispatches. Document completion and any remaining hardware or
environment blockers without claiming production readiness.

## Verification to date

- Web suite: **253 tests passed**, including bag rule/route tests. Web and DB
  typecheck plus web lint passed before the final opt-in UI edit; rerun them.
- Migrations 0078–0081 applied to **development-01 only**. The host-pinned
  rollback-only integration script passed: opt-in, tenant isolation, direct
  manifest-write denial, immutable lot count, asymmetric boundary, stale and
  simulator rejection, idempotency, load replay denial, manual-dispatch guard,
  automatic completion and immutable audit. No fixture rows were committed.
- Neon Data API schema-cache refresh and a signed-in client read/RPC test remain
  pending; the migrator prints the console refresh instruction after changes.
- Browser opened the real dispatch route and reached the login gate. No signed-in
  session was available in the test browser, so the actual lot page's visual and
  interaction checks remain pending. Do not claim the grid was browser-verified.
- The earlier local Supabase test services were unavailable; the current runtime
  uses Neon. Do not mistake the SQL transaction test for Data API or browser
  verification.
- No real scale was identified or connected.

Use Node 20.20.2 via the project PATH convention. The pure rules are portable;
their caller still owns session authorization, transaction boundaries, trusted
timestamps and persisted duplicate-load prevention.
