CREATE TABLE "payroll_adjustments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"day" date NOT NULL,
	"kind" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"note" text,
	CONSTRAINT "estate_adjustment" CHECK (kind in ('Allowance','Advance','Deduction') and amount>0)
);
--> statement-breakpoint
CREATE TABLE "workforce_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"general" boolean NOT NULL,
	"tea" boolean NOT NULL,
	"rubber" boolean NOT NULL,
	CONSTRAINT "workforce_types_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_type_valid" CHECK (length(trim(name)) between 1 and 100 and (general or tea or rubber))
);
--> statement-breakpoint
CREATE TABLE "payroll_rates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"day" date NOT NULL,
	"worker_id" uuid,
	"type_id" uuid,
	"basis" text NOT NULL,
	"base" numeric(12, 2) NOT NULL,
	"regular" integer NOT NULL,
	"ot" numeric(12, 2) NOT NULL,
	CONSTRAINT "payroll_rates_factory_id_worker_id_day_unique" UNIQUE("factory_id","worker_id","day"),
	CONSTRAINT "payroll_rates_factory_id_type_id_day_unique" UNIQUE("factory_id","type_id","day"),
	CONSTRAINT "rate_target" CHECK (num_nonnulls(worker_id,type_id)=1),
	CONSTRAINT "estate_rate" CHECK (regular between 1 and 1440 and ot>=0 and ((basis in ('Daily','Hourly') and base>0) or (basis='Ledger' and base=0)))
);
--> statement-breakpoint
CREATE TABLE "workforce_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"worker_id" uuid NOT NULL,
	"day" date NOT NULL,
	"type_id" uuid NOT NULL,
	"crop" text NOT NULL,
	"task" text NOT NULL,
	"start_min" integer NOT NULL,
	"duration" integer NOT NULL,
	"unpaid" integer NOT NULL,
	"note" text,
	"quality" integer,
	"leaf" numeric,
	"litres" numeric,
	"latex" numeric,
	"drc" numeric,
	"scrap" numeric,
	"wage" numeric(12, 2),
	CONSTRAINT "estate_time" CHECK (start_min between 0 and 1439 and duration between 1 and 1439 and unpaid >= 0 and unpaid < duration),
	CONSTRAINT "estate_yield" CHECK (length(trim(task)) between 1 and 100 and wage >= 0 and
  ((crop='Tea' and quality is not null and quality between 1 and 10 and leaf>=0 and litres is null and latex is null and drc is null and scrap is null)
  or (crop='General' and quality is null and leaf is null and litres is null and latex is null and drc is null and scrap is null) or (crop='Rubber' and quality is null and leaf is null and litres>=0 and latex>=0 and drc between 0 and 100 and scrap>=0 and (latex is null)=(drc is null))))
);
--> statement-breakpoint
CREATE TABLE "workforce_employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"type_id" uuid NOT NULL,
	CONSTRAINT "workforce_employees_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "estate_worker_fields" CHECK (length(trim(name)) between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "workspace_module_grants" DROP CONSTRAINT "workspace_module_known";--> statement-breakpoint
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_adjustments" ADD CONSTRAINT "payroll_adjustments_factory_id_worker_id_workforce_employees_factory_id_id_fk" FOREIGN KEY ("factory_id","worker_id") REFERENCES "public"."workforce_employees"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_types" ADD CONSTRAINT "workforce_types_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "payroll_rates_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "payroll_rates_factory_id_worker_id_workforce_employees_factory_id_id_fk" FOREIGN KEY ("factory_id","worker_id") REFERENCES "public"."workforce_employees"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payroll_rates" ADD CONSTRAINT "payroll_rates_factory_id_type_id_workforce_types_factory_id_id_fk" FOREIGN KEY ("factory_id","type_id") REFERENCES "public"."workforce_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_type_id_workforce_types_factory_id_id_fk" FOREIGN KEY ("factory_id","type_id") REFERENCES "public"."workforce_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_worker_id_workforce_employees_factory_id_id_fk" FOREIGN KEY ("factory_id","worker_id") REFERENCES "public"."workforce_employees"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_type_id_workforce_types_factory_id_id_fk" FOREIGN KEY ("factory_id","type_id") REFERENCES "public"."workforce_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payroll_adjustments_date" ON "payroll_adjustments" USING btree ("factory_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "workforce_type_name" ON "workforce_types" USING btree ("factory_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "estate_one_wage" ON "workforce_shifts" USING btree ("factory_id","worker_id","day") WHERE wage is not null;--> statement-breakpoint
CREATE INDEX "workforce_shifts_date" ON "workforce_shifts" USING btree ("factory_id","day","worker_id");--> statement-breakpoint
CREATE UNIQUE INDEX "estate_name" ON "workforce_employees" USING btree ("factory_id",lower("name"));--> statement-breakpoint
ALTER TABLE "workspace_module_grants" ADD CONSTRAINT "workspace_module_known" CHECK ("workspace_module_grants"."module" in ('leaf-handling', 'auction', 'production', 'accounts', 'employees', 'payroll'));
--> statement-breakpoint
-- Payroll consumes both ledgers. A payroll grant alone cannot expose attendance.
DO $$
DECLARE tbl text; predicate text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workforce_types','workforce_employees','workforce_shifts','payroll_rates','payroll_adjustments'] LOOP
    predicate := 'factory_id = (select public.current_factory_id()) and (select public.current_user_role()) = ''owner''
      and (select (public.current_workspace_policy()->''modules'') ? ''employees'')';
    IF tbl IN ('payroll_rates','payroll_adjustments') THEN
      predicate := predicate || ' and (select (public.current_workspace_policy()->''modules'') ? ''payroll'')';
    END IF;
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM public,anon,authenticated',tbl);
    EXECUTE format('CREATE POLICY factory_isolation ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',tbl,predicate,predicate);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated',tbl);
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.estate_check_shift() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE assigned uuid;
BEGIN
  SELECT w.type_id INTO assigned FROM public.workforce_employees w
    WHERE w.factory_id=NEW.factory_id AND w.id=NEW.worker_id FOR UPDATE;
  IF TG_OP='INSERT' OR NEW.worker_id<>OLD.worker_id OR NEW.day<>OLD.day THEN
    NEW.type_id:=assigned;
  ELSE
    NEW.type_id:=OLD.type_id;
  END IF;
  IF assigned IS NULL OR NOT EXISTS (SELECT FROM public.workforce_types t
    WHERE t.factory_id=NEW.factory_id AND t.id=NEW.type_id AND
    CASE NEW.crop WHEN 'Tea' THEN t.tea WHEN 'Rubber' THEN t.rubber WHEN 'General' THEN t.general ELSE false END)
    OR EXISTS (SELECT FROM public.workforce_shifts s WHERE s.factory_id=NEW.factory_id
      AND s.worker_id=NEW.worker_id AND s.day=NEW.day AND s.id<>NEW.id AND s.type_id<>NEW.type_id)
  THEN RAISE EXCEPTION 'Invalid work form or employee type' USING ERRCODE='23514'; END IF;
  IF EXISTS (SELECT FROM public.workforce_shifts s WHERE s.factory_id=NEW.factory_id
    AND s.worker_id=NEW.worker_id AND s.id<>NEW.id AND s.day BETWEEN NEW.day-1 AND NEW.day+1
    AND (s.day-NEW.day)*1440+s.start_min < NEW.start_min+NEW.duration
    AND (s.day-NEW.day)*1440+s.start_min+s.duration > NEW.start_min) THEN
    RAISE EXCEPTION 'Overlapping estate shifts' USING ERRCODE='23P01';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.estate_check_shift() FROM PUBLIC;
CREATE TRIGGER estate_check_shift BEFORE INSERT OR UPDATE ON public.workforce_shifts
FOR EACH ROW EXECUTE FUNCTION public.estate_check_shift();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workspace_search_product(scope text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN scope IN ('workforce.types','workforce.employees','workforce.shifts','workforce.attendance','workforce.tea','workforce.rubber') THEN 'employees'
    WHEN scope IN ('workforce.rates','workforce.adjustments','workforce.monthly','workforce.daily','workforce.categories') THEN 'payroll'
    WHEN scope IN ('users.accounts', 'users.roles', 'users.role-page-permissions', 'users.staff-directory', 'users.devices') THEN 'core'
    WHEN scope IN ('payment-statement-lines', 'dashboard-collector-intake', 'dashboard-recent-weighings', 'leaf.suppliers', 'leaf.collectors', 'leaf.vehicles', 'leaf.drivers', 'leaf.lines', 'leaf.line-drivers', 'communications.sent-messages', 'communications.supplier-requests', 'payments.adjustments', 'payments.tier-assignments', 'payments.quality-tiers', 'payments.base-rates', 'payments.statements', 'leaf.weighings') THEN 'leaf-handling'
    WHEN scope IN ('stock.reports') THEN 'production'
    WHEN scope IN ('acknowledgement-reconciliation', 'auction-by-sale', 'contract-lines', 'acknowledgement-orphan-resolver', 'workflow-audit-ack', 'settlement-status', 'bank-credit-resolver', 'workflow-audit-bank', 'valuation-lines', 'reconciliation-brokers', 'auction-sale-documents', 'auction-sales-overview', 'dispatches-in-sale', 'dispatch-detail-invoices', 'auction-sales-side-list', 'auction-documents-side-list', 'framework.background-jobs', 'auction.brokers', 'auction.marks', 'auction.broker-rates', 'auction.grades', 'auction.invoice-prefixes', 'auction.prefix-approvals', 'auction.warehouses', 'auction.broker-grade-thresholds', 'auction.sale-lines', 'auction.dispatches', 'auction.dispatch-lots', 'auction.reprint-overview', 'auction.invoice-overview', 'auction.dispatch-bags', 'auction.dispatch-progress', 'auction.physical-dispatches', 'auction.sales-side-list', 'auction.documents-side-list', 'auction.eligible-broker-invoices') THEN 'auction'
    WHEN scope ~ '^(acknowledgement-candidates|bank-settlement-candidates|reconciliation-doctypes|dispatch-bag-preview)-[a-fA-F0-9-]{36}$' THEN 'auction'
    ELSE NULL END
$$;
