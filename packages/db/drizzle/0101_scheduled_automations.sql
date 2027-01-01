CREATE TABLE "automation_processes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"module" text DEFAULT 'scheduled-automations' NOT NULL,
	"program_key" text NOT NULL,
	"label" text NOT NULL,
	"runner_login" text NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"interval_minutes" integer DEFAULT 5 NOT NULL,
	"revision" uuid DEFAULT gen_random_uuid() NOT NULL,
	"next_due_at" timestamp with time zone,
	"lease" uuid,
	"lease_until" timestamp with time zone,
	"source_at" timestamp with time zone,
	"latest" jsonb,
	"last_success_at" timestamp with time zone,
	"last_failure_at" timestamp with time zone,
	CONSTRAINT "automation_processes_runner_login_unique" UNIQUE("runner_login"),
	CONSTRAINT "automation_factory_program" UNIQUE("factory_id","program_key"),
	CONSTRAINT "automation_module" CHECK ("automation_processes"."module" = 'scheduled-automations'),
	CONSTRAINT "automation_key" CHECK ("automation_processes"."program_key" ~ '^[a-z][a-z0-9-]{0,47}$'),
	CONSTRAINT "automation_label" CHECK (length(trim("automation_processes"."label")) between 1 and 80),
	CONSTRAINT "automation_login" CHECK (left("automation_processes"."runner_login", 41) = 'blm_run_' || replace("automation_processes"."factory_id"::text, '-', '') || '_' and "automation_processes"."runner_login" ~ '^blm_run_[a-z0-9_]{1,48}$'),
	CONSTRAINT "automation_interval" CHECK ("automation_processes"."interval_minutes" between 5 and 60 and "automation_processes"."interval_minutes" % 5 = 0),
	CONSTRAINT "automation_lease" CHECK (("automation_processes"."lease" is null) = ("automation_processes"."lease_until" is null)),
	CONSTRAINT "automation_latest" CHECK (("automation_processes"."source_at" is null) = ("automation_processes"."latest" is null) and ("automation_processes"."latest" is null or (jsonb_typeof("automation_processes"."latest") = 'object' and octet_length("automation_processes"."latest"::text) <= 16384)))
);
--> statement-breakpoint
ALTER TABLE "workspace_module_grants" DROP CONSTRAINT "workspace_module_known";--> statement-breakpoint
ALTER TABLE "automation_processes" ADD CONSTRAINT "automation_processes_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "automation_processes" ADD CONSTRAINT "automation_module_grant_fk" FOREIGN KEY ("factory_id","module") REFERENCES "public"."workspace_module_grants"("factory_id","module") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_module_grants" ADD CONSTRAINT "workspace_module_known" CHECK ("workspace_module_grants"."module" in ('leaf-handling', 'auction', 'production', 'accounts', 'employees', 'payroll', 'scheduled-automations'));
--> statement-breakpoint
-- No automatic grants or assignment backfill. The module FK removes all of a
-- business's assignments when its subscription is revoked.
ALTER TABLE public.automation_processes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.automation_processes FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, factory_id, label, program_key, enabled, interval_minutes, source_at,
  latest, last_success_at, last_failure_at, next_due_at, revision) ON public.automation_processes TO authenticated;
GRANT UPDATE (enabled, interval_minutes) ON public.automation_processes TO authenticated;
CREATE POLICY automation_owner_read ON public.automation_processes FOR SELECT TO authenticated
  USING (factory_id = (SELECT public.current_factory_id()) AND (SELECT public.current_user_role()) = 'owner');
CREATE POLICY automation_owner_settings ON public.automation_processes FOR UPDATE TO authenticated
  USING (factory_id = (SELECT public.current_factory_id()) AND (SELECT public.current_user_role()) = 'owner')
  WITH CHECK (factory_id = (SELECT public.current_factory_id()) AND (SELECT public.current_user_role()) = 'owner');
CREATE POLICY automation_module_access ON public.automation_processes AS RESTRICTIVE FOR ALL TO authenticated
  USING (factory_id = (SELECT public.current_factory_id()) AND
    (SELECT public.current_workspace_policy()->'modules') ? 'scheduled-automations')
  WITH CHECK (factory_id = (SELECT public.current_factory_id()) AND
    (SELECT public.current_workspace_policy()->'modules') ? 'scheduled-automations');
--> statement-breakpoint
CREATE POLICY platform_automation_audit ON public.workspace_policy_audit FOR INSERT TO blm_module_operator
  WITH CHECK (relation = 'automation_processes' AND operation IN ('INSERT','DELETE')
    AND database_role = current_user || '/' || nullif(current_setting('blm.operator_id',true),'')::uuid::text);
--> statement-breakpoint
-- Only assignment metadata is visible to the platform grant role.
GRANT SELECT (id, factory_id, program_key, label), INSERT (factory_id, program_key, label, runner_login),
  DELETE ON public.automation_processes TO blm_module_operator;
CREATE POLICY automation_platform ON public.automation_processes FOR ALL TO blm_module_operator
  USING (factory_id IS NOT NULL AND nullif(current_setting('blm.operator_id', true),'')::uuid IS NOT NULL)
  WITH CHECK (factory_id IS NOT NULL AND nullif(current_setting('blm.operator_id', true),'')::uuid IS NOT NULL
    AND NOT enabled AND latest IS NULL);
--> statement-breakpoint
CREATE FUNCTION public.reset_automation_schedule() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.enabled IS DISTINCT FROM OLD.enabled OR NEW.interval_minutes IS DISTINCT FROM OLD.interval_minutes THEN
    NEW.revision := gen_random_uuid();
    NEW.lease := NULL;
    NEW.lease_until := NULL;
    NEW.next_due_at := NULL;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.reset_automation_schedule() FROM PUBLIC;
CREATE TRIGGER automation_schedule_change BEFORE UPDATE OF enabled, interval_minutes
  ON public.automation_processes FOR EACH ROW EXECUTE FUNCTION public.reset_automation_schedule();
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'blm_automation_runner') THEN
    CREATE ROLE blm_automation_runner NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'blm_automation_runner'
    AND (rolcanlogin OR rolbypassrls OR rolsuper OR rolinherit OR rolcreaterole OR rolcreatedb))
    OR pg_has_role('authenticated','blm_automation_runner','MEMBER')
    OR pg_has_role('anon','blm_automation_runner','MEMBER') THEN
    RAISE EXCEPTION 'Unsafe automation role';
  END IF;
END $$;
GRANT USAGE ON SCHEMA public TO blm_automation_runner;
GRANT SELECT (factory_id, active) ON public.workspace_settings TO blm_automation_runner;
GRANT SELECT (factory_id, require_device_approval, require_mfa) ON public.workspace_security_policies TO blm_automation_runner;
GRANT SELECT (factory_id, module) ON public.workspace_module_grants TO blm_automation_runner;
GRANT SELECT (id, factory_id, program_key, runner_login, enabled, revision, interval_minutes,
  lease, lease_until, next_due_at, source_at), UPDATE (lease, lease_until, next_due_at,
  source_at, latest, last_success_at, last_failure_at) ON public.automation_processes TO blm_automation_runner;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workspace_search_product(scope text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN scope = 'automations.processes' THEN 'scheduled-automations'
    WHEN scope IN ('workforce.types','workforce.employees','workforce.shifts','workforce.attendance','workforce.tea','workforce.rubber', 'workforce.employment-types', 'workforce.departments', 'workforce.designations', 'workforce.locations', 'workforce.units', 'workforce.fields', 'workforce.templates', 'workforce.template-fields', 'workforce.activities', 'workforce.type-activities', 'workforce.performance-templates', 'workforce.indicators', 'workforce.performance') THEN 'employees'
    WHEN scope IN ('workforce.payTypes','workforce.override-history','workforce.rates','workforce.adjustments','workforce.monthly','workforce.daily','workforce.categories') THEN 'payroll'
    WHEN scope IN ('users.accounts', 'users.roles', 'users.role-page-permissions', 'users.staff-directory', 'users.devices') THEN 'core'
    WHEN scope IN ('payment-statement-lines', 'dashboard-collector-intake', 'dashboard-recent-weighings', 'leaf.suppliers', 'leaf.collectors', 'leaf.vehicles', 'leaf.drivers', 'leaf.lines', 'leaf.line-drivers', 'communications.sent-messages', 'communications.supplier-requests', 'payments.adjustments', 'payments.tier-assignments', 'payments.quality-tiers', 'payments.base-rates', 'payments.statements', 'leaf.weighings') THEN 'leaf-handling'
    WHEN scope IN ('stock.reports') THEN 'production'
    WHEN scope IN ('acknowledgement-reconciliation', 'auction-by-sale', 'contract-lines', 'acknowledgement-orphan-resolver', 'workflow-audit-ack', 'settlement-status', 'bank-credit-resolver', 'workflow-audit-bank', 'valuation-lines', 'reconciliation-brokers', 'auction-sale-documents', 'auction-sales-overview', 'dispatches-in-sale', 'dispatch-detail-invoices', 'auction-sales-side-list', 'auction-documents-side-list', 'framework.background-jobs', 'auction.brokers', 'auction.marks', 'auction.broker-rates', 'auction.grades', 'auction.invoice-prefixes', 'auction.prefix-approvals', 'auction.warehouses', 'auction.broker-grade-thresholds', 'auction.sale-lines', 'auction.dispatches', 'auction.dispatch-lots', 'auction.reprint-overview', 'auction.invoice-overview', 'auction.dispatch-bags', 'auction.dispatch-progress', 'auction.physical-dispatches', 'auction.sales-side-list', 'auction.documents-side-list', 'auction.eligible-broker-invoices') THEN 'auction'
    WHEN scope ~ '^(acknowledgement-candidates|bank-settlement-candidates|reconciliation-doctypes|dispatch-bag-preview)-[a-fA-F0-9-]{36}$' THEN 'auction'
    ELSE NULL END
$$;
--> statement-breakpoint
-- The login is provisioned per business and program. Its fixed factory prefix
-- limits even grant lookups. No caller-provided session settings establish identity.
CREATE POLICY automation_workspace ON public.workspace_settings FOR SELECT TO blm_automation_runner
  USING (left(session_user::text, 41) = 'blm_run_' || replace(factory_id::text, '-', '') || '_' AND active);
CREATE POLICY automation_security ON public.workspace_security_policies FOR SELECT TO blm_automation_runner
  USING (left(session_user::text, 41) = 'blm_run_' || replace(factory_id::text, '-', '') || '_'
    AND NOT require_mfa AND NOT require_device_approval);
CREATE POLICY automation_product ON public.workspace_module_grants FOR SELECT TO blm_automation_runner
  USING (left(session_user::text, 41) = 'blm_run_' || replace(factory_id::text, '-', '') || '_'
    AND module = 'scheduled-automations');
CREATE POLICY automation_runner_scope ON public.automation_processes FOR ALL TO blm_automation_runner
  USING (runner_login = session_user AND enabled
    AND EXISTS (SELECT 1 FROM public.workspace_settings w
      JOIN public.workspace_security_policies s USING (factory_id)
      JOIN public.workspace_module_grants g USING (factory_id)
      WHERE w.factory_id = automation_processes.factory_id AND w.active
        AND NOT s.require_mfa AND NOT s.require_device_approval AND g.module = 'scheduled-automations'))
  WITH CHECK (runner_login = session_user AND enabled
    AND EXISTS (SELECT 1 FROM public.workspace_settings w
      JOIN public.workspace_security_policies s USING (factory_id)
      JOIN public.workspace_module_grants g USING (factory_id)
      WHERE w.factory_id = automation_processes.factory_id AND w.active
        AND NOT s.require_mfa AND NOT s.require_device_approval AND g.module = 'scheduled-automations'));
