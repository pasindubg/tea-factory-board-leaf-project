# Portable monitoring worker

## Dependency map at ffc2bf57

| Existing path | Boundary and check | Rollback |
| --- | --- | --- |
| Web vercel-build.sh and both vercel.json files | Keep Vercel's branch mapping, migration owner, deployment hooks and authenticated tick. Explicit Node commands validate the same endpoints without migrating. | Restore the existing Vercel entry points. |
| Web platform request-host, workspace-host and Neon auth | Pin direct hosts and the configured origin before existing membership checks. Reject conflicting proxy metadata. | Remove the Node runtime configuration. |
| Mobile API check-deployment and mobile/web | Preserve production journal readiness, /field, /api/mobile, shell origin and APK. Check the built site and health under Node. | Serve the previous combined build. |
| Web lib/jobs | Auction-only, actor-bound, frozen. No monitoring registration, cron change or second import consumer. | Stop the independent scheduler. |
| Neon and GLTea | Exercise leases and RLS in disposable PostgreSQL with synthetic replay only. No existing business gets a binding. | Disable the replay binding and retain its history. |

## Run from the repository root

Use Node 20.20.2 or later and pnpm 9.15.9. The image uses a digest-pinned Node 22 base.
No .env file is needed. Keep ERP environment files out of the worker.

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/worker test
pnpm --dir apps/worker start run-due --once --dry-run
docker build -t blm-worker:replay -f apps/worker/Dockerfile .
docker run --rm --network none --read-only --memory 192m --cpus 0.5 blm-worker:replay run-due --once --dry-run
WORKER_TEST_IMAGE=blm-worker:replay pnpm --dir apps/worker test:postgres
```

The dry-run validates the three [v1 JSON definitions](../apps/worker/fixtures/plan.json)
and processes one synthetic dryer and two synthetic troughs in memory. It ignores
all connection settings. The database test creates a disposable PostgreSQL 17
container on a random loopback port. It creates separately authenticated synthetic logins, runs the image
twice against the same schedule, reads scoped health and stops the container.
Omit WORKER_TEST_IMAGE to exercise the same engine directly in Node. Only the
test harness has setup credentials. No database server, migration files, operator
passwords, ERP secrets, browser sessions or vendor client ship in the image.

## AWS Lambda preview

The preview uses the same synthetic dry run as the CLI. It ignores the
invocation payload and only packages the validation and processing modules,
fixture and Zod. It needs no GLTea, Neon or ERP credentials. AWS Lambda and
the Docker CLI remain separate entry points.

1. In the BLMCloud project console, select Mumbai (`ap-south-1`). In
   CloudFormation, choose **Create stack** with a new resource and upload
   [preview-stack.yaml](../apps/worker/lambda/preview-stack.yaml). Use
   `blm-worker-preview` as the stack name. Keep `ExistingGitHubProvider`
   false on a new account. Set it to true only if the project's IAM identity
   providers already include `token.actions.githubusercontent.com` with
   audience `sts.amazonaws.com`.
2. Review the resources, acknowledge IAM creation and submit. The stack
   creates a placeholder function, a log group with seven-day retention, a
   logging role and a deployment role. The latter trusts GitHub OIDC from
   this repository's main branch and can only read the preview configuration,
   update its code and invoke it. The stack creates no schedule or public URL.
3. Once the stack reaches `CREATE_COMPLETE`, copy `GitHubDeployRoleArn`
   from **Outputs**. In GitHub, under **Settings → Secrets and variables →
   Actions → Variables**, add the repository variable `AWS_WORKER_ROLE_ARN`
   with that value. Use the project's role ARN.
4. The merge introducing this workflow builds and tests only. Run **Actions →
   BLM Lambda preview → Run workflow** on main for the first deployment.
   Later pushes to main deploy automatically only for TypeScript changes under
   `apps/worker/src/` or changes to `apps/worker/lambda/index.mjs`. Use manual
   dispatch for changes to fixtures, dependencies or packaging alone. Pull
   requests only build and test. Without the variable, deployment is skipped.
5. Check the job summary for the verified commit. The workflow checks the
   deployed code hash and invokes the function. Expect
   `{"synthetic":true,"dryRun":true,"stove":1,"trough":2}`.

To test locally, use Node.js 24 and run `pnpm --dir apps/worker test` followed
by `bash apps/worker/lambda/package.sh`. The script verifies the extracted
package locally. No manual worker upload is needed.

To stop deployments, remove the repository variable. To roll back, revert the
worker change through a pull request to main. For a failed verification after
upload, inspect the deployed code before retrying. The workflow does not
automatically roll back. If a stack update restores the placeholder, run the
workflow again. Keep the five-minute schedule off until live collection and
tenant authorization are ready. Live readings must not accumulate in Neon.
Only actual firewood insertion timestamps may be recorded for that feature.

## Scheduled Automations

The production worker runs separately from the on-demand preview. The preview
Lambda uses in-memory fixtures. The production Lambda reads the authorized
Kumudu Tea Factory shift from GLTea and updates one record per factory and
program. EventBridge Scheduler wakes the function every five minutes. Owners
choose an interval from 5 to 60 minutes in five-minute steps. Lambda checks
the enabled flag and due time in Neon before logging in to GLTea. Vercel
reads the latest result through the signed-in owner's tenant session.

### First deployment

1. In BLMCloud, open CloudFormation in Mumbai (`ap-south-1`). Create a
   standard stack named `blm-automations-live` from
   [production-stack.yaml](../apps/worker/lambda/production-stack.yaml).
   The template uses the GitHub OIDC provider from the preview stack.
   Keep rollback and validation enabled. Review the IAM roles and acknowledge
   IAM creation. Wait for CREATE_COMPLETE. The schedule starts disabled.
2. Copy the stack output `GitHubProductionRoleArn` to the GitHub Actions
   repository variable `AWS_AUTOMATION_ROLE_ARN`. Keep the preview role
   separate. After release, manually run **BLM production automations** on
   `blm-cloud-release` and check the deployment hash in its summary. Later
   pushes to that branch touching worker TypeScript or the production handler
   deploy automatically. The workflow packages the code and does not invoke
   the production function.
3. Verify the Vercel production build applied migration
   `0101_scheduled_automations`. Confirm Kumudu's factory UUID using the
   production workspace record. Check that the business is active and eligible
   under its existing security policies. A workspace requiring MFA or device
   approval will deny this service identity. Keep those protections in place.
4. Provision a separate Neon login via SQL with a generated password. Use
   `blm_run_<32 lowercase hex digits of the factory UUID>_gltea` as the
   login. Use the production database only. Never grant the login membership
   in neon_superuser, authenticated, or a platform role. For example, in a
   private psql session as the provisioning administrator, substitute the
   correct identifier and use the interactive password prompt.

   ```sql
   CREATE ROLE blm_run_FACTORYHEX_gltea LOGIN INHERIT NOCREATEDB NOCREATEROLE
     NOBYPASSRLS IN ROLE blm_automation_runner;
   \password blm_run_FACTORYHEX_gltea
   ```

5. Set `BLM_AUTOMATION_DEPLOYMENTS` on Vercel **Production** only, replacing
   both placeholders with the verified factory identifiers. This catalog is
   server-side metadata. Deploy the updated environment. If an installation
   uses `BLM_WORKSPACES`, include the module in the Kumudu allowlist.

   ```json
   [{"factoryId":"FACTORY-UUID","key":"gltea-kumudu","label":"Kumudu GLTea sensors","login":"blm_run_FACTORYHEX_gltea"}]
   ```

6. In AWS Lambda, open `blm-automations-production` → Configuration →
   Environment variables. Set `GLTEA_USERNAME` and `GLTEA_PASSWORD` privately
   for the read-only GLTea account. Set `BLM_AUTOMATION_DATABASE_URL` to the
   direct production Neon connection for the restricted login with URL-encoded
   password and TLS. Set `BLM_AUTOMATION_MODE` to `production`. The deployment
   role can read Lambda configuration. Limit access to trusted release maintainers.
7. In the platform account, select Kumudu, enable **Scheduled Automations**
   and grant **Kumudu GLTea sensors** under **Automation Processes**. As the
   Kumudu owner, open **BLM Cloud → Scheduled Automations**, edit the assigned
   process, select **Enabled** and save **5** minutes.
8. With the AWS schedule still disabled, run a single Lambda console test
   using `{}`. Confirm `updated` and compare the source time, Dryer 2 and
   six hygrometers with GLTea. Refresh the owner's list to see the latest
   data. Confirm a different business cannot see or run this process. Then
   enable `blm-automations-every-5-minutes` in EventBridge Scheduler, group
   `blm-automations-production`. Verify a second scheduled run. An unchanged
   source timestamp preserves the previous reading.

Pause in BLM Cloud to stop a process. Revoking the process deletes its current
result. Removing the module revokes all its process grants. Disable the AWS
schedule for a global stop. Recheck the schedule and Lambda code after a stack
update. Each additional program requires a reviewed handler and its own
business-specific runner identity. Catalog changes alone do not revoke grants.

## Security and execution

This is a replay implementation. The [fixture DDL](../apps/worker/fixtures/replay.sql)
is exclusively for an empty disposable database named blm_replay. It is outside
Drizzle and never runs on application startup. It models the service boundary
without adding an ERP module, altering an entitlement, impersonating a user or
exposing new tenant tables to authenticated browsers. The existing Neon job
identity is specific to auction imports. It must never run monitoring.

The only runtime variables are WORKER_ENABLED (must equal true to claim)
and WORKER_REPLAY_URLS (a secret JSON array of one to four PostgreSQL URLs).
The normal command with no enable flag is a successful disabled no-op. A
connection requires a dedicated blm_replay_ login with membership in
blm_replay_runner. Supply one login per workspace connection. Never supply an
owner, employee, Supabase secret, general DATABASE_URL or JOBS_TICK_SECRET.
Use certificate-verified TLS outside the private local test network. Run
`health` with the same scoped service configuration for redacted timestamps,
lag, next attempt and failure counts. Restrict log access to authorized operators.

- A trusted fixture administrator creates immutable revisions with validated
  definitions and mappings. Only stored bindings activate them. Session identity
  and RLS enforce ownership, active status, module, expiry, connection, revision
  and consumer permissions. The plan contains no factory or credential.
- The scheduler wakes the CLI every five minutes in UTC (`*/5 * * * *`).
  Server time determines the slot from the approved interval. Each wake
  schedules the current slot and drains bounded pending work. It does not
  fabricate readings for missed slots. Each login uses one connection and
  gets up to six claims per invocation, round-robin, with an eight-second
  collector limit, 30-second leases, a 90-second run deadline and short SQL
  timeouts. SIGTERM/SIGINT stop new work. Unfinished leases expire.
- A per-login transaction lock serializes control changes and short commits.
  Claims use row locks and random tokens. An access check precedes collection.
  The transaction closes before collecting. Completion rechecks the binding
  generation, permission and unexpired token. Three attempts maximum with
  60/120 second delays, serviced on the next eligible wake. Revisions never
  change under an existing run. Superseded work stays inaccessible.
- A source commit saves authorized samples and creates independent stove and
  trough runs atomically. The unique key includes factory, connection, stage,
  sensor and UTC source time. A replay cannot update collection time. A failed
  consumer uses stored samples. A crash before source commit may require
  another read. Only committed effects are idempotent.
- Before processing a stored batch, the worker verifies its strict JSON shape,
  active sensor mapping, stage, unit, database row identity, timestamp and
  quality. A malformed batch retries without publishing partial readings,
  repeating the other consumer or fetching the source again.
- The analyzer preserves explicit source offsets, UTC time, collection time,
  unit and quality. Shift dates change at 18:00 Colombo. Missing bulbs stay
  null. A reversed difference stays negative. Conflicts within a batch are
  flagged. Stove output is observation-only. There is no alarm, dose,
  equipment command, delivery or live GLTea HTTP capability.

## Opt-in Node hosting checks

The existing web and mobile-api apps each support `pnpm run build:node` and
`pnpm run start:node` from the app directory. These commands set BLM_RUNTIME
to node. Supply BLM_DEPLOYMENT_ENV, BLM_GIT_REF, BLM_PROXY_MODE,
NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_DATA_BACKEND, NEON_DATABASE_URL,
NEON_AUTH_BASE_URL, NEXT_PUBLIC_NEON_AUTH_BASE_URL and NEXT_PUBLIC_NEON_DATA_API_URL.
Use the existing preview/main or production/blm-cloud-release mapping.
Use BLM_WORKSPACE_HOSTS, BLM_WORKSPACE_SLUG and BLM_PLATFORM_HOST only for
approved mappings. Keep any existing BLM_WORKSPACES narrowing filter.
The startup stamp must match the build. No Node command runs ERP migrations.
The mobile production check still waits for the ERP migration journal.

Listen on 127.0.0.1 by default, or set BLM_BIND_HOST to 0.0.0.0 in an isolated
container and set PORT. Use BLM_PROXY_MODE=https behind an exclusive TLS proxy
which overwrites forwarding headers and preserves the direct host. Use direct
only for local HTTP smoke checks. The Next server supplies same-host metadata.
Do not expose a plain HTTP listener publicly. GET /api/health reports liveness
only. A healthy response says nothing about sign-in or database readiness.

## Release boundary and rollback

The worker CI workflow builds a SHA-tagged image and runs offline and
PostgreSQL checks. It publishes nothing. For a separately approved Render Cron
replay, publish the reviewed image through the approved registry, pin its
immutable digest, use the image entrypoint with arguments `run-due --once`,
and configure only the replay secrets above. No inbound worker route is needed.
The host operator pauses the schedule or removes WORKER_ENABLED. The fixture
administrator can switch off active, module_enabled, stove or trough on the
binding, or expire it. The generation change fences in-flight commits. Retain
history and restore the previous image digest before restarting. The two Vercel
deployments roll back independently. No ERP schema rollback is required.

Live rollout is blocked until a reviewed tenant-scoped server boundary checks
persisted Neon grants, subscriptions and service identity, and scoped migration,
audit, owner controls and device permissions have passed staging checks. The
fixture flags are not an ERP authorization source. Confirm the vendor host,
read-only protocol, units, mappings, cadence, cursor and response limits first.
Rehearse a single opted-in observation-only factory and compare source lag,
gaps, conflicts across batches and Neon load. Stop on any estate regression,
leak, duplicate effect or availability impact. Live alarms, load recording,
tablet pages and recommendations require separate safety and hardware validation.

## Verification record, 28 December 2026

The starting point was ffc2bf57 on both fetched branches. The web baseline
had 450 passing tests. The final web suite had 453. The following checks
passed locally in addition to the worker commands above.

```sh
pnpm turbo lint
pnpm turbo typecheck
pnpm turbo test
pnpm --dir packages/api test:payments
pnpm --dir packages/db typecheck
pnpm --dir apps/web typecheck
pnpm --dir apps/web lint
pnpm --dir apps/web test
pnpm --dir apps/mobile-api exec tsc --noEmit
pnpm --dir apps/web build:node
pnpm --dir apps/mobile-api build:node
```

Both Node and Vercel preview fixtures returned HTTP 200 for both health routes,
web login and the mobile root. For Vercel the endpoint verifier ran first,
followed by the ordinary web and mobile-api builds. No migration script ran.
The four worker unit tests and all fourteen PostgreSQL checks including the
container passed. PostgreSQL tests used distinct local logins with identical
sensor names. The estate fixture has no binding. These checks do not establish
hosted sign-in, customer payroll parity or live authorization. No verified
synthetic-only Neon branch or authorized GLTea feed was supplied. Hosted
RLS/auth checks, Android hardware, latency and compute measurements remain open.
