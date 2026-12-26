CREATE TABLE "payroll_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"day" date NOT NULL,
	"actor_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pay_type_id" uuid,
	"reason" text NOT NULL,
	"revision" integer NOT NULL,
	"wage" numeric(12, 2),
	CONSTRAINT "pay_override_revision" UNIQUE("factory_id","day","worker_id","revision"),
	CONSTRAINT "pay_override_valid" CHECK (length(trim(reason)) between 1 and 500 and revision>0 and wage>=0)
);
--> statement-breakpoint
CREATE TABLE "workforce_pay_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"basis" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_pay_types_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "pay_type_valid" CHECK (name=trim(name) and length(name) between 1 and 80 and basis in ('Daily','Hourly','Ledger'))
);
--> statement-breakpoint
CREATE TABLE "payroll_periods" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"day" date NOT NULL,
	"version" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	CONSTRAINT "pay_period_month" UNIQUE("factory_id","day"),
	CONSTRAINT "pay_period_first" CHECK (extract(day from day)=1)
);
--> statement-breakpoint
ALTER TABLE "payroll_rates" DROP CONSTRAINT "payroll_rates_factory_id_worker_id_day_unique";--> statement-breakpoint
ALTER TABLE "payroll_rates" DROP CONSTRAINT "payroll_rates_factory_id_type_id_day_unique";--> statement-breakpoint
INSERT INTO public.workforce_pay_types(factory_id,name,basis)
SELECT f.id,b,b FROM public.factories f CROSS JOIN unnest(ARRAY['Daily','Hourly','Ledger']) b;
--> statement-breakpoint
ALTER TABLE public.payroll_rates ADD COLUMN pay_type_id uuid;
UPDATE public.payroll_rates r SET pay_type_id=p.id FROM public.workforce_pay_types p
WHERE p.factory_id=r.factory_id AND p.basis=r.basis;
ALTER TABLE public.payroll_rates ALTER COLUMN pay_type_id SET NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD COLUMN "pay_type_id" uuid;--> statement-breakpoint
-- Preserve the former personal-first, then most recent group rate for each shift.
-- Bypass only the form regeneration trigger under this transaction's DDL lock.
ALTER TABLE public.workforce_shifts DISABLE TRIGGER estate_check_shift;
UPDATE public.workforce_shifts s SET pay_type_id=(
  SELECT r.pay_type_id FROM public.payroll_rates r WHERE r.factory_id=s.factory_id
    AND (r.worker_id=s.worker_id OR r.type_id=s.type_id) AND r.day<=s.day
  ORDER BY (r.worker_id IS NOT NULL) DESC, r.day DESC LIMIT 1
);
ALTER TABLE public.workforce_shifts ENABLE TRIGGER estate_check_shift;
--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "pay_type_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll_overrides" ADD CONSTRAINT "payroll_overrides_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_overrides" ADD CONSTRAINT "payroll_overrides_factory_id_worker_id_workforce_employees_factory_id_id_fk" FOREIGN KEY ("factory_id","worker_id") REFERENCES "public"."workforce_employees"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_overrides" ADD CONSTRAINT "payroll_overrides_factory_id_pay_type_id_workforce_pay_types_factory_id_id_fk" FOREIGN KEY ("factory_id","pay_type_id") REFERENCES "public"."workforce_pay_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_pay_types" ADD CONSTRAINT "workforce_pay_types_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_periods" ADD CONSTRAINT "payroll_periods_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pay_type_name" ON "workforce_pay_types" USING btree ("factory_id",lower("name"));--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "payroll_rates_factory_id_pay_type_id_workforce_pay_types_factory_id_id_fk" FOREIGN KEY ("factory_id","pay_type_id") REFERENCES "public"."workforce_pay_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_pay_type_id_workforce_pay_types_factory_id_id_fk" FOREIGN KEY ("factory_id","pay_type_id") REFERENCES "public"."workforce_pay_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_pay_type_id_workforce_pay_types_factory_id_id_fk" FOREIGN KEY ("factory_id","pay_type_id") REFERENCES "public"."workforce_pay_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "pay_rate_person" UNIQUE("factory_id","worker_id","pay_type_id","day");--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "pay_rate_group" UNIQUE("factory_id","type_id","pay_type_id","day");
--> statement-breakpoint
CREATE FUNCTION public.seed_pay_types() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  INSERT INTO public.workforce_pay_types(factory_id,name,basis)
    SELECT NEW.id,b,b FROM unnest(ARRAY['Daily','Hourly','Ledger']) b;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.seed_pay_types() FROM PUBLIC;
CREATE TRIGGER seed_pay_types AFTER INSERT ON public.factories FOR EACH ROW EXECUTE FUNCTION public.seed_pay_types();
--> statement-breakpoint
DO $$
DECLARE tbl text; predicate text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workforce_pay_types','payroll_overrides','payroll_periods'] LOOP
    predicate := 'factory_id = (select public.current_factory_id()) and (select public.current_user_role()) = ''owner''
      and (select (public.current_workspace_policy()->''modules'') ? ''employees'')';
    predicate := predicate || ' and (select (public.current_workspace_policy()->''modules'') ? ''payroll'')';
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated',tbl);
    EXECUTE format('CREATE POLICY factory_isolation ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',tbl,predicate,predicate);
    EXECUTE format('GRANT SELECT,INSERT ON public.%I TO authenticated',tbl);
  END LOOP;
END $$;
GRANT UPDATE,DELETE ON public.workforce_pay_types TO authenticated;
--> statement-breakpoint
-- Serialize payroll inputs and the final review within one business. The shift
-- guard must still see closed months when Payroll has subsequently been disabled.
CREATE FUNCTION public.guard_payroll_month() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE tenant uuid := CASE WHEN TG_OP='DELETE' THEN OLD.factory_id ELSE NEW.factory_id END;
BEGIN
  IF TG_OP='UPDATE' AND (NEW.factory_id,NEW.id)<>(OLD.factory_id,OLD.id) THEN
    RAISE EXCEPTION 'Identity is immutable' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(tenant::text,99));
  IF TG_TABLE_NAME IN ('workforce_shifts','payroll_adjustments','payroll_overrides') THEN
    IF EXISTS (SELECT FROM public.payroll_periods WHERE factory_id=tenant AND
        (day=date_trunc('month',OLD.day)::date OR day=date_trunc('month',NEW.day)::date)) THEN
      RAISE EXCEPTION 'Payroll finalized' USING ERRCODE='P9001';
    END IF;
  END IF;
  IF TG_TABLE_NAME='workforce_shifts' AND TG_OP<>'INSERT' THEN
    IF (TG_OP='DELETE' OR (NEW.worker_id,NEW.day)<>(OLD.worker_id,OLD.day))
      AND NOT EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=tenant AND worker_id=OLD.worker_id AND day=OLD.day AND id<>OLD.id)
      AND (SELECT pay_type_id FROM public.payroll_overrides WHERE factory_id=tenant AND worker_id=OLD.worker_id AND day=OLD.day ORDER BY revision DESC LIMIT 1) IS NOT NULL THEN
      RAISE EXCEPTION 'Clear payroll override first' USING ERRCODE='P9002';
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_payroll_month() FROM PUBLIC;
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workforce_shifts','workforce_employees','workforce_types','workforce_pay_types',
      'payroll_adjustments','payroll_overrides','payroll_rates','payroll_periods'] LOOP
    EXECUTE format('CREATE TRIGGER a_payroll_guard BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.guard_payroll_month()',tbl);
  END LOOP;
END $$;
--> statement-breakpoint
-- Return only first effective dates for each eligible assignment. No compensation details.
CREATE FUNCTION public.workforce_pay_options() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path=pg_catalog AS $$
  SELECT CASE WHEN public.current_user_role()='owner'
    AND (public.current_workspace_policy()->'modules') ?& ARRAY['employees','payroll']
  THEN jsonb_build_object(
    'today',(now() AT TIME ZONE 'Asia/Colombo')::date,
    'payTypes',ARRAY(SELECT jsonb_build_object('id',id,'name',name,'basis',basis,'active',active)
      FROM public.workforce_pay_types WHERE factory_id=public.current_factory_id() ORDER BY name),
    'assignments',ARRAY(SELECT jsonb_build_object('worker_id',worker_id,'type_id',type_id,'pay_type_id',pay_type_id,'day',min(day))
      FROM public.payroll_rates WHERE factory_id=public.current_factory_id() GROUP BY worker_id,type_id,pay_type_id)
  ) END
$$;
REVOKE ALL ON FUNCTION public.workforce_pay_options() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workforce_pay_options() TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.payroll_validate_type() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE method text; chosen uuid; other boolean; person uuid; as_of date; eligible uuid[];
BEGIN
  IF TG_TABLE_NAME='workforce_pay_types' THEN
    IF NEW.basis<>OLD.basis THEN RAISE EXCEPTION 'Immutable basis' USING ERRCODE='P9003'; END IF;
    RETURN NEW;
  END IF;
  IF TG_TABLE_NAME='workforce_employees' THEN
    IF TG_OP='UPDATE' AND NEW.type_id=OLD.type_id AND NEW.pay_type_id IS NOT DISTINCT FROM OLD.pay_type_id THEN RETURN NEW; END IF;
    person:=NEW.id;
    as_of:=(now() AT TIME ZONE 'Asia/Colombo')::date;
  ELSIF TG_TABLE_NAME='workforce_shifts' THEN
    IF TG_OP='UPDATE' AND (OLD.worker_id,OLD.day)=(NEW.worker_id,NEW.day)
       AND NEW.pay_type_id IS NOT DISTINCT FROM OLD.pay_type_id THEN RETURN NEW; END IF;
    person:=NEW.worker_id;
    as_of:=NEW.day;
  END IF;
  IF person IS NOT NULL THEN
    SELECT array_agg(DISTINCT p.id) INTO eligible FROM public.payroll_rates r
      JOIN public.workforce_pay_types p ON (p.factory_id,p.id)=(r.factory_id,r.pay_type_id)
      WHERE r.factory_id=NEW.factory_id AND p.active AND r.day<=as_of AND (r.worker_id=person OR r.type_id=NEW.type_id);
    IF NEW.pay_type_id IS NOT NULL AND NOT coalesce(NEW.pay_type_id=ANY(eligible),false) THEN
      RAISE EXCEPTION 'Unassigned pay type' USING ERRCODE='P9005';
    END IF;
  END IF;
  IF TG_TABLE_NAME='workforce_shifts' THEN
    SELECT s.pay_type_id INTO chosen FROM public.workforce_shifts s WHERE s.factory_id=NEW.factory_id
      AND s.worker_id=NEW.worker_id AND s.day=NEW.day AND s.id<>NEW.id LIMIT 1;
    other:=FOUND;
    IF NEW.pay_type_id IS NULL THEN
      IF other THEN NEW.pay_type_id:=chosen; RETURN NEW;
      ELSE
        SELECT pay_type_id INTO NEW.pay_type_id FROM public.workforce_employees WHERE factory_id=NEW.factory_id AND id=NEW.worker_id AND pay_type_id=ANY(eligible);
        IF NEW.pay_type_id IS NULL AND cardinality(eligible)=1 THEN NEW.pay_type_id:=eligible[1]; END IF;
        IF NEW.pay_type_id IS NULL AND cardinality(eligible)>1 THEN
          RAISE EXCEPTION 'Choose a pay type' USING ERRCODE='P9005';
        END IF;
      END IF;
    END IF;
    IF other AND NEW.pay_type_id IS DISTINCT FROM chosen THEN
      RAISE EXCEPTION 'Inconsistent daily pay type' USING ERRCODE='P9004';
    END IF;
  END IF;
  IF NEW.pay_type_id IS NOT NULL THEN
    SELECT basis INTO method FROM public.workforce_pay_types WHERE factory_id=NEW.factory_id AND id=NEW.pay_type_id
      AND (active OR (TG_TABLE_NAME='payroll_rates' AND TG_OP='UPDATE' AND OLD.pay_type_id=NEW.pay_type_id));
    IF method IS NULL THEN RAISE EXCEPTION 'Invalid pay type' USING ERRCODE='P9005'; END IF;
  END IF;
  IF TG_TABLE_NAME='payroll_rates' THEN
    IF NEW.pay_type_id IS NULL THEN
      SELECT id INTO NEW.pay_type_id FROM public.workforce_pay_types WHERE factory_id=NEW.factory_id
        AND name=NEW.basis AND basis=NEW.basis AND active;
    ELSE NEW.basis:=method; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.payroll_validate_type() FROM PUBLIC;
CREATE TRIGGER pay_type_basis BEFORE UPDATE ON public.workforce_pay_types FOR EACH ROW EXECUTE FUNCTION public.payroll_validate_type();
CREATE TRIGGER pay_employee BEFORE INSERT OR UPDATE ON public.workforce_employees FOR EACH ROW EXECUTE FUNCTION public.payroll_validate_type();
CREATE TRIGGER pay_shift BEFORE INSERT OR UPDATE ON public.workforce_shifts FOR EACH ROW EXECUTE FUNCTION public.payroll_validate_type();
CREATE TRIGGER pay_rate BEFORE INSERT OR UPDATE ON public.payroll_rates FOR EACH ROW EXECUTE FUNCTION public.payroll_validate_type();
--> statement-breakpoint
CREATE FUNCTION public.payroll_override_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
DECLARE method text; previous integer;
BEGIN
  NEW.actor_id:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub';
  NEW.recorded_at:=clock_timestamp();
  SELECT coalesce(max(revision),0) INTO previous FROM public.payroll_overrides
    WHERE factory_id=NEW.factory_id AND worker_id=NEW.worker_id AND day=NEW.day;
  IF NEW.revision<>previous+1 THEN RAISE EXCEPTION 'Stale override' USING ERRCODE='P9006'; END IF;
  IF NOT EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=NEW.factory_id AND worker_id=NEW.worker_id AND day=NEW.day) THEN
    RAISE EXCEPTION 'Missing shift' USING ERRCODE='P9006';
  END IF;
  IF NEW.pay_type_id IS NOT NULL THEN
    SELECT basis INTO method FROM public.workforce_pay_types WHERE factory_id=NEW.factory_id AND id=NEW.pay_type_id AND active;
    IF method IS NULL OR NOT EXISTS (SELECT FROM public.payroll_rates r JOIN public.workforce_shifts s ON s.factory_id=r.factory_id
      AND (s.worker_id=r.worker_id OR s.type_id=r.type_id) WHERE s.factory_id=NEW.factory_id AND s.day=NEW.day
      AND s.worker_id=NEW.worker_id AND r.day<=s.day AND r.pay_type_id=NEW.pay_type_id) THEN
      RAISE EXCEPTION 'Missing rate' USING ERRCODE='P9007';
    END IF;
  END IF;
  IF (coalesce(method,'')='Ledger')<>(NEW.wage IS NOT NULL) THEN RAISE EXCEPTION 'Check ledger pay' USING ERRCODE='P9008'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.payroll_override_entry() FROM PUBLIC;
CREATE TRIGGER pay_override BEFORE INSERT ON public.payroll_overrides FOR EACH ROW EXECUTE FUNCTION public.payroll_override_entry();

--> statement-breakpoint
-- One consistent, tenant-scoped read. Omit work measurements and notes from payroll snapshots.
CREATE FUNCTION public.payroll_review(period_start date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE tenant uuid := public.current_factory_id(); period_end date := period_start + interval '1 month';
  frozen public.payroll_periods; inputs jsonb;
BEGIN
  IF tenant IS NULL OR public.current_user_role() IS DISTINCT FROM 'owner'
    OR NOT coalesce((public.current_workspace_policy()->'modules') ?& ARRAY['employees','payroll'],false)
    OR period_start IS NULL OR extract(day from period_start)<>1 THEN
    RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO frozen FROM public.payroll_periods WHERE factory_id=tenant AND day=period_start;
  IF FOUND THEN RETURN frozen.snapshot || jsonb_build_object('closed',frozen.recorded_at,'closedBy',frozen.actor_id); END IF;
  SELECT jsonb_build_object(
    'employees',ARRAY(SELECT jsonb_build_object('id',id,'name',name,'type_id',type_id,'active',active,'code',code)
      FROM public.workforce_employees WHERE factory_id=tenant ORDER BY name,id),
    'types',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.workforce_types t WHERE factory_id=tenant ORDER BY name,id),
    'payTypes',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.workforce_pay_types t WHERE factory_id=tenant ORDER BY name,id),
    'shifts',ARRAY(SELECT jsonb_build_object('id',id,'worker_id',worker_id,'type_id',type_id,'day',day,
      'duration',duration,'unpaid',unpaid,'wage',wage,'pay_type_id',pay_type_id)
      FROM public.workforce_shifts WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY day,id),
    'rates',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_rates t WHERE factory_id=tenant AND day<period_end ORDER BY day DESC,id),
    'adjustments',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_adjustments t WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY day DESC,id),
    'overrides',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_overrides t WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY revision DESC,id)
  ) INTO inputs;
  RETURN inputs || jsonb_build_object('version',md5(inputs::text));
END $$;
REVOKE ALL ON FUNCTION public.payroll_review(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payroll_review(date) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public.payroll_close() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  NEW.actor_id:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub';
  NEW.recorded_at:=clock_timestamp();
  NEW.snapshot:=public.payroll_review(NEW.day);
  IF NEW.factory_id IS DISTINCT FROM public.current_factory_id() OR NEW.snapshot ? 'closed'
    OR NEW.version IS DISTINCT FROM NEW.snapshot->>'version' THEN
    RAISE EXCEPTION 'Stale payroll' USING ERRCODE='P9006';
  END IF;
  IF jsonb_array_length(NEW.snapshot->'shifts')=0 OR EXISTS (
    WITH days AS (
      SELECT worker_id,type_id,day,pay_type_id,count(wage) AS wages FROM public.workforce_shifts
      WHERE factory_id=NEW.factory_id AND day>=NEW.day AND day<NEW.day+interval '1 month'
      GROUP BY worker_id,type_id,day,pay_type_id
    )
    SELECT FROM days d
    LEFT JOIN LATERAL (SELECT pay_type_id FROM public.payroll_overrides WHERE factory_id=NEW.factory_id
      AND worker_id=d.worker_id AND day=d.day ORDER BY revision DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (
      SELECT count(DISTINCT r.pay_type_id) AS choices,min(r.basis) AS basis FROM public.payroll_rates r
      WHERE r.factory_id=NEW.factory_id AND r.day<=d.day AND (r.worker_id=d.worker_id OR r.type_id=d.type_id)
      AND (r.pay_type_id=coalesce(o.pay_type_id,d.pay_type_id)
        OR (coalesce(o.pay_type_id,d.pay_type_id) IS NULL AND EXISTS (
          SELECT FROM public.workforce_pay_types p WHERE p.factory_id=r.factory_id AND p.id=r.pay_type_id AND p.active)))
    ) candidate ON true
    WHERE choices<>1 OR (o.pay_type_id IS NULL AND d.wages<>CASE WHEN basis='Ledger' THEN 1 ELSE 0 END)
  ) THEN RAISE EXCEPTION 'Incomplete payroll' USING ERRCODE='P9009'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.payroll_close() FROM PUBLIC;
CREATE TRIGGER pay_close BEFORE INSERT ON public.payroll_periods FOR EACH ROW EXECUTE FUNCTION public.payroll_close();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workspace_search_product(scope text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN scope IN ('workforce.types','workforce.employees','workforce.shifts','workforce.attendance','workforce.tea','workforce.rubber', 'workforce.employment-types', 'workforce.departments', 'workforce.designations', 'workforce.locations', 'workforce.units', 'workforce.fields', 'workforce.templates', 'workforce.template-fields', 'workforce.activities', 'workforce.type-activities', 'workforce.performance-templates', 'workforce.indicators', 'workforce.performance') THEN 'employees'
    WHEN scope IN ('workforce.payTypes','workforce.override-history','workforce.rates','workforce.adjustments','workforce.monthly','workforce.daily','workforce.categories') THEN 'payroll'
    WHEN scope IN ('users.accounts', 'users.roles', 'users.role-page-permissions', 'users.staff-directory', 'users.devices') THEN 'core'
    WHEN scope IN ('payment-statement-lines', 'dashboard-collector-intake', 'dashboard-recent-weighings', 'leaf.suppliers', 'leaf.collectors', 'leaf.vehicles', 'leaf.drivers', 'leaf.lines', 'leaf.line-drivers', 'communications.sent-messages', 'communications.supplier-requests', 'payments.adjustments', 'payments.tier-assignments', 'payments.quality-tiers', 'payments.base-rates', 'payments.statements', 'leaf.weighings') THEN 'leaf-handling'
    WHEN scope IN ('stock.reports') THEN 'production'
    WHEN scope IN ('acknowledgement-reconciliation', 'auction-by-sale', 'contract-lines', 'acknowledgement-orphan-resolver', 'workflow-audit-ack', 'settlement-status', 'bank-credit-resolver', 'workflow-audit-bank', 'valuation-lines', 'reconciliation-brokers', 'auction-sale-documents', 'auction-sales-overview', 'dispatches-in-sale', 'dispatch-detail-invoices', 'auction-sales-side-list', 'auction-documents-side-list', 'framework.background-jobs', 'auction.brokers', 'auction.marks', 'auction.broker-rates', 'auction.grades', 'auction.invoice-prefixes', 'auction.prefix-approvals', 'auction.warehouses', 'auction.broker-grade-thresholds', 'auction.sale-lines', 'auction.dispatches', 'auction.dispatch-lots', 'auction.reprint-overview', 'auction.invoice-overview', 'auction.dispatch-bags', 'auction.dispatch-progress', 'auction.physical-dispatches', 'auction.sales-side-list', 'auction.documents-side-list', 'auction.eligible-broker-invoices') THEN 'auction'
    WHEN scope ~ '^(acknowledgement-candidates|bank-settlement-candidates|reconciliation-doctypes|dispatch-bag-preview)-[a-fA-F0-9-]{36}$' THEN 'auction'
    ELSE NULL END
$$;

NOTIFY pgrst, 'reload schema';
