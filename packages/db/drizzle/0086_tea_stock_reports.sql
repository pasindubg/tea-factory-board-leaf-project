CREATE TABLE "tea_stock_reports" (
	"id" uuid PRIMARY KEY NOT NULL,
	"factory_id" uuid NOT NULL,
	"grade" text NOT NULL,
	"quantity_kg" numeric(10, 2) NOT NULL,
	"reported_by" uuid NOT NULL,
	"reported_at" timestamp with time zone DEFAULT now() NOT NULL,
	"reported_date" date GENERATED ALWAYS AS ((reported_at AT TIME ZONE 'Asia/Colombo')::date) STORED,
	CONSTRAINT "tea_stock_reports_quantity" CHECK ("tea_stock_reports"."quantity_kg" >= 0 and "tea_stock_reports"."quantity_kg" < 100000000)
);
--> statement-breakpoint
ALTER TABLE "tea_stock_reports" ADD CONSTRAINT "tea_stock_reports_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tea_stock_reports" ADD CONSTRAINT "tea_stock_reports_factory_id_grade_auction_grades_factory_id_code_fk" FOREIGN KEY ("factory_id","grade") REFERENCES "public"."auction_grades"("factory_id","code") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "tea_stock_reports" ADD CONSTRAINT "tea_stock_reports_factory_id_reported_by_users_factory_id_id_fk" FOREIGN KEY ("factory_id","reported_by") REFERENCES "public"."users"("factory_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_tea_stock_reports_factory_time" ON "tea_stock_reports" USING btree ("factory_id","reported_at");
--> statement-breakpoint
ALTER TABLE public.tea_stock_reports ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.tea_stock_reports TO authenticated;
CREATE POLICY stock_read ON public.tea_stock_reports FOR SELECT TO authenticated
  USING (factory_id = public.current_factory_id() AND (
    public.current_user_role() IN ('owner','manager','supervisor','accountant')
    OR (public.current_user_role() = 'stock_taker' AND reported_by = auth.uid())
  ));
CREATE POLICY stock_record ON public.tea_stock_reports FOR INSERT TO authenticated
  WITH CHECK (factory_id = public.current_factory_id() AND reported_by = auth.uid()
    AND public.current_user_role() = 'stock_taker' AND reported_at = now()
    AND EXISTS (SELECT 1 FROM public.users WHERE id = auth.uid() AND active IS NOT FALSE)
    AND EXISTS (SELECT 1 FROM public.auction_grades g WHERE g.factory_id = tea_stock_reports.factory_id
      AND g.code = tea_stock_reports.grade AND g.active));
--> statement-breakpoint
-- Several legacy relations grant factory-wide access. The mobile stock profile
-- needs only its own login, active grade lookups and its own submissions.
DO $$
DECLARE rel record;
BEGIN
  FOR rel IN SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace
    AND relrowsecurity AND relkind = 'r' AND relname <> 'tea_stock_reports'
  LOOP
    IF rel.relname IN ('users', 'auction_grades') THEN
      EXECUTE format('CREATE POLICY stock_lookup ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated USING
        ((SELECT public.current_user_role()) IS DISTINCT FROM ''stock_taker'' OR %s)', rel.relname,
        CASE rel.relname WHEN 'users' THEN 'id = auth.uid()' ELSE 'active' END);
      EXECUTE format('CREATE POLICY stock_no_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated
        WITH CHECK ((SELECT public.current_user_role()) IS DISTINCT FROM ''stock_taker'')', rel.relname);
      EXECUTE format('CREATE POLICY stock_no_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated
        USING ((SELECT public.current_user_role()) IS DISTINCT FROM ''stock_taker'')', rel.relname);
      EXECUTE format('CREATE POLICY stock_no_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated
        USING ((SELECT public.current_user_role()) IS DISTINCT FROM ''stock_taker'')', rel.relname);
    ELSE
      EXECUTE format('CREATE POLICY stock_no_access ON public.%I AS RESTRICTIVE FOR ALL TO authenticated
        USING ((SELECT public.current_user_role()) IS DISTINCT FROM ''stock_taker'')', rel.relname);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
INSERT INTO public.access_roles (factory_id, key, name, base_role, system_role)
SELECT id, 'stock_taker', 'Stock taker', 'stock_taker', true FROM public.factories
ON CONFLICT DO NOTHING;
