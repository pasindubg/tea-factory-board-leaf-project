# BLM Cloud workspace foundation

## Resume here

Use the current working tree. It includes earlier uncommitted stock, access,
dispatch and other edits, including migrations 0086 and 0087. Inspect git status
and the migration journal first. Preserve those edits. Do not reset, bulk-stage
or recreate this work from HEAD. Read AGENTS.md and required project skills.

One existing factories.id represents one organization. Keep factory_id as the
physical ownership key across Neon, RLS, object paths, jobs and session-scoped
queries. No tenant key migration has run. The existing users row binds one
auth identity to one factory. Multi-membership is future work. Never select
a tenant based solely on a request parameter, hostname, device ID or username.

## Implemented in this working tree

- Migration 0088 creates workspace settings, module grants, security policy
  and operator audit tables. It explicitly provisions legacy factories and
  preserves existing policy defaults. Workspace settings and grants are
  read-only for tenant accounts. Platform provisioning changes are audited.
- apps/web/lib/workspace-policy.ts reads current_workspace_policy with the
  session client. The no-argument invoker RPC uses RLS and checks active
  membership. It requires both a workspace and a security policy row.
  A deployment pin or the optional pilot filter can further narrow access.
- profile.ts and visible-modules.ts apply workspace rules before owner shortcuts,
  custom roles and user filters. Auction owner operations also use module gates.
  The access editor uses the authenticated owner's workspace for its choices.
- neon/mobile-session.ts checks actor and factory against the authenticated RPC
  results and narrows mobile flows for bootstrap, resources and commands.
  Supplier document operations check the product even for office roles.
- Core destinations are users, roles, user-devices and personal-settings.
  Other web destinations use roles.ts. Stock uses production. Current remaining
  mobile flows use leaf-handling. The auction alias covers shared actions.
  Overview reads leaf data and is therefore not core.
- Tests in workspace-policy.test.ts and mobile-registration.test.ts cover
  tenant pinning, invalid configuration, owner checks, role ceilings, mobile
  overrides and blocked writes. No environment setting was enabled.

**Release boundary.** See the latest verification below. Keep new security-required
workspaces closed until owner recovery and possession checks work end to end.
The current mobile session binding is separate from device approval.

## Implementation sequence for GPT-6.2 Solo

Work in these small, independently tested stages. Do not deploy, alter hosted
databases or open a PR. Update this file with results and remaining blockers.

1. **Persist policy and membership.** Trace request_uid, current_factory_id,
   users, factories, module_permissions, tenant-data.ts and Neon session setup.
   Add forward-only Drizzle migrations, snapshots and journal entries after
   the actual latest migration. Use a one-to-one workspace settings row per
   factory with unique normalized slug and status. Keep users as the current
   membership authority, enforce active membership, and use composite
   (factory_id, user_id) references to users(factory_id,id) for new records.
   Add a module grant table with a unique factory/product pair and a security
   policy per workspace. Backfill each existing factory explicitly with its
   existing products and compatible access. New workspaces receive only
   assigned products. Platform operators alone change purchased grants.
   Owners can only administer permitted local settings. Prevent self-elevation.
   Apply scoped RLS, constraints, allowlists, auditing and verification in the
   same change. A missing, inactive or unreadable workspace must deny access.
   Replace the registry adapter with request-scoped verified reads. Avoid any
   process-wide current tenant. Do not fall back to legacy grants on DB errors.
2. **Close all access paths.** Resolve a trusted workspace slug before web
   and mobile login. Validate it against the authenticated membership before
   returning a usable session. Reject unknown hosts and forged forwarding
   headers. Keep usernames globally unique until lookup and recovery are
   safely scoped. Recheck grants on each request and job execution. Inventory
   requireProfile-only actions, list resources, search, file signing, API routes,
   direct Neon Data API, SQL functions and caches. Add DB product checks to
   existing tenant and role predicates without weakening them. Test redirects
   for a workspace with no leaf handling, including owner and no-access cases.
   Add a neutral landing page if needed. Test registry parity across web and
   standalone mobile API. Keep the current job actor bound to its original
   tenant and abort after revocation or reassignment.
3. **Owner-approved devices and sessions.** Add tenant-bound credential,
   pending/approved/revoked device, session and append-only audit records.
   Use a maintained WebAuthn implementation and verified mobile key proofs.
   Require fresh single-use challenges bound to actor, workspace, session and
   expected origin. A device label, header or fingerprint cannot prove possession.
   Enforce step-up MFA, approval, session expiry and revocation server-side.
   Keep pending sessions limited to enrollment and sign-out. Implement owner
   bootstrap and recovery before enforcement. Start with the proposed defaults
   of two approved devices per employee and one active session, configurable
   within a platform minimum. Enforce limits atomically. Reuse the user-devices
   area and list framework. Never log tokens, private keys or OTPs.
4. **Pilot a separate business only after isolation passes.** Build a payroll
   entitlement and a non-tea workspace using shared identity and controls.
   Keep payroll out of the initial security changes. Use the estate workbook
   for requirements. Confirm rates, overtime, deductions and approvals first.
   Keep historical pay terms effective-dated. Test that neither business can
   read, mutate, export or infer the other's data.

## Verification gates

Use Node 20.20.2. Run pnpm --dir apps/web test, typecheck and lint separately,
pnpm --dir apps/mobile-api exec tsc --noEmit --incremental false and pnpm --dir
packages/db typecheck. Use an isolated seeded local stack for db:verify-rls and
db:verify-auth after sourcing local .env. Also run the Neon equivalents on a
dedicated disposable test branch when available. Verify migrations on fresh and
populated test databases. Test two tenants, foreign IDs and forged payloads,
wrong-workspace credentials, disabled modules for owners, revoked memberships,
stale sessions, device replay, cross-tenant approval, concurrent sessions,
background jobs and storage. Verify web, mobile and API denial before any
side effect. Confirm existing tea operations with the original grants.

## Stage 1 verification update

The local app uses Neon project blm-project-sg, development-01. The legacy
DATABASE_URL points at localhost. The Neon branch initially ended at 0087. Use NEON_DATABASE_URL for the verified branch. Do not
run seed or password-resetting verification against existing development data.
Disposable PGlite PostgreSQL ran the full chain through 0088 empty and with
two legacy factories before 0088. Both received four grants. Neon prelude,
grants and request UID rewriting ran with a local Auth session table fixture.
Seed, verify-rls and verify-tenant-invariants passed (60 tables). Hosted Auth
and Data API integration remain separate release checks.

## Stage 2 implementation and tests

0089 extends the existing identity function and adds restrictive product
policies. The shared grades lookup permits production reads. Security-required
workspaces stay closed until verified sessions are available. Host allowlists
apply to web and mobile. The original factory and the current owner's dispatch
rights are checked at job execution. The sole current worker is a dispatch import.
The first pass had 335 passing tests and clean type checks. Disposable PostgreSQL RLS
and invariant suites passed, including revocation for a signed-in owner.
Live Neon Auth, API, proxy and S3 integration still require a branch test.

## Latest development state

The authorized development-01 branch has 0088–0091, three workspaces and
twelve legacy grants. Production still ends at 0087. A separate pending
Neon Auth user was inserted in each branch with no credential, no business
membership and no provider administrator role. The identity UUID, not a
username or email, is pinned separately per environment. No password is
part of a migration or build. Read ENVIRONMENT_CHANGES for activation.

The operator area lives under app/platform and lib/platform. The transaction
assumes blm_module_operator after session validation. Tenant accounts must
never have membership in this role. Its only business-facing operations are
reading workspace settings and grants and enabling or disabling one known
product. The database trigger attributes grant changes to the operator UUID.
A product can never be enabled by a tenant owner, role or mobile assignment.
Core user administration and personal settings remain available.

For a new feature, map the page entitlement and mobile flow, register tables,
RPCs, storage buckets and list searches in lib/platform, and add the matching
SQL restrictive policies. Update the explicit Neon grants only after that.
Give each new job a specific entitlement and execution gate. Do not use a
role-only gate for business operations. Test unknown keys, stale assignments,
direct links, raw queries, revocation, search state and files. Never authorize
from a client-supplied factory. Keep provider login flows server-side.
The open-ended auth proxy is retired.

Verification through 0091 includes fresh and populated PGlite with local Neon
session fixtures, seeded verify-rls, verify-tenant-invariants, web tests and
lint, web, mobile web, mobile API and database type checks. Hosted development
checks verified all 61 public tables have RLS, 50 have restrictive product
rules, both views are invoker views, a tenant owner sees one workspace and
cannot insert grants, and the operator role cannot select suppliers. Local
HTTP checks verified anonymous redirects and both sign-in pages. Hosted
SQL checks use database roles and simulated claims. Real Auth, Data API,
Android and S3 lifecycle tests are still required. The sandbox Node runtime
could not resolve the Neon SQL endpoint. Use the Neon connector for branch
inspection. Never run the password-resetting Neon test suite on existing data.

## Next prompt

Continue in the current dirty checkout. Read AGENTS.md, the required skills,
this handoff and the product and environment docs. Verify Stage 2 end to end
with disposable Neon Auth accounts and a dedicated test branch. Confirm
disabled products deny web pages, mobile commands, direct reads, jobs, file
signing and search state for owners and staff. Check the standalone API host
map and the platform session separately. Preserve the two pending software
owner identities. Implement Stage 3 in the order above, including recovery,
single-use challenges, verified browser and Android proofs, atomic limits,
session revocation and audit. Keep security-required workspaces closed until
verification passes. No production edits, deploy, PR or payroll.

## Web module layout (2026-12-16)

The web app remains one Next.js deployment. Keep URL entry points, layouts,
route parameters and server page composition in apps/web/app. Paths below
are relative to apps/web.

- lib/platform owns workspace resolution, user access, roles, profile gates,
  tenant scoping and operator services. lib/profile, lib/roles, lib/tenant-data,
  lib/workspace-host and lib/workspace-policy re-export the same implementations
  for existing callers.
- lib/framework/lists owns list commands, search, validation and preferences.
  Shared UI stays in components. The job engine stays in lib/jobs and the
  storage adapters stay in lib/db and lib/neon.
- lib/modules/auction owns auction actions, views, dispatches and imports.
  lib/modules/leaf-handling owns intake, suppliers, field operations and
  payments. lib/modules/production owns the stock report view. Pure auction
  and payment engines remain in packages/api. Schema and RLS stay in packages/db.
- Register integrations in lib/list-resource-registry, lib/list-lov-registry,
  lib/mobile-resource-registry and lib/jobs/registry. These remain central
  integration points. Some reads still live in the registries and server
  pages. Keep new business logic in its owning module and use the existing
  scoped access gates. Do not import another business module directly.

lib/platform/architecture.test.ts checks direct imports and scans dashboard
and module code for privileged clients. All 350 web tests, web lint, web and
mobile API type checks and both Next.js builds passed in local verification.
The web build warned about import.meta in unpdf. Hosted integration checks
listed above remain open. No migration or deployment was performed.

## Software-owner business administration

The portal at /platform now provisions a business, system roles, workspace
policy and first owner together. The permanent workspace code survives a
business rename. Usernames and emails must be unique across businesses.
Add owners using a fresh identity. Changing either owner credential deletes
the owner's Neon sessions. Reissued tokens and live sign-in still require
hosted verification. Passwords are entered by the operator and no email is sent.

Only the separately verified software operator can use lib/platform/businesses.ts.
This service uses the server database connection for provisioning, owner
directory reads and credential management. These operations record the operator
ID and target in workspace_policy_audit. Module grants still run under
blm_module_operator. No database grants, migrations or existing policies change.

New businesses start without subscribed modules. The security defaults block
login until MFA and device approval are implemented. Choosing password-only
sign-in explicitly at creation uses the existing legacy login policy for the
new workspace only. Existing deployment host mappings and allowlists still
apply. Provisioning does not edit DNS or deployment variables.
