-- Harden the existing identity helper. Querying users through its own RLS
-- would recurse. This function returns only the calling identity's factory.
CREATE OR REPLACE FUNCTION public.current_factory_id() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT u.factory_id FROM public.users u
  JOIN public.workspace_settings w USING (factory_id)
  JOIN public.workspace_security_policies s USING (factory_id)
  WHERE u.id = auth.uid() AND u.active IS TRUE AND w.active
    AND NOT s.require_mfa AND NOT s.require_device_approval
$$;
--> statement-breakpoint
-- Restrictive policies intersect with the original role and ownership rules.
-- A production-only workspace may read the common grade dictionary.
DO $$
DECLARE
  item record;
  predicate text;
BEGIN
  FOR item IN
    SELECT 'leaf-handling' AS product, unnest(ARRAY[
      'collectors','drivers','line_drivers','lines','lots','payment_lines','payment_settings',
      'payments','price_rates','quality_tiers','request_types','supplier_adjustments',
      'supplier_messages','supplier_registration_counters','supplier_requests','supplier_tiers',
      'suppliers','vehicles','weighings'
    ]) AS tbl
    UNION ALL SELECT 'auction', unnest(ARRAY[
      'auction_audit','auction_bundled_dispatch_invoices','auction_bundled_dispatches',
      'auction_dispatch_lot_checks','auction_dispatch_bags','auction_dispatch_bag_events',
      'auction_grade_aliases','auction_grades','auction_lots','auction_sales','auction_warehouses',
      'bank_txns','broker_grade_thresholds','broker_rates','brokers','buyers','doc_imports',
      'invoice_number_prefixes','invoice_prefix_exceptions','lot_invoices','marks','sale_lines',
      'settlement_charges','settlements','valuations','vat_ledger'
    ])
    UNION ALL SELECT 'production','tea_stock_reports'
    UNION ALL SELECT 'leaf-handling','BACKGROUND_JOB_RUNS'
    UNION ALL SELECT 'leaf-handling','BACKGROUND_JOB_SCHEDULES'
  LOOP
    predicate := format('factory_id = (SELECT public.current_factory_id()) AND
      (SELECT (public.current_workspace_policy()->''modules'') ? %L)',item.product);
    IF item.tbl = 'auction_grades' THEN
      EXECUTE format('CREATE POLICY workspace_grades_read ON public.auction_grades AS RESTRICTIVE
        FOR SELECT TO authenticated USING ((%s) OR (factory_id = (SELECT public.current_factory_id())
        AND (SELECT (public.current_workspace_policy()->''modules'') ? ''production'')))',predicate);
      EXECUTE format('CREATE POLICY workspace_grades_insert ON public.auction_grades AS RESTRICTIVE
        FOR INSERT TO authenticated WITH CHECK (%s)',predicate);
      EXECUTE format('CREATE POLICY workspace_grades_update ON public.auction_grades AS RESTRICTIVE
        FOR UPDATE TO authenticated USING (%s) WITH CHECK (%s)',predicate,predicate);
      EXECUTE format('CREATE POLICY workspace_grades_delete ON public.auction_grades AS RESTRICTIVE
        FOR DELETE TO authenticated USING (%s)',predicate);
    ELSE
      EXECUTE format('CREATE POLICY workspace_product ON public.%I AS RESTRICTIVE
        FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',item.tbl,predicate,predicate);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE POLICY workspace_documents ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING (CASE bucket_id
  WHEN 'auction-documents' THEN (SELECT (public.current_workspace_policy()->'modules') ? 'auction')
  WHEN 'supplier-documents' THEN (SELECT (public.current_workspace_policy()->'modules') ? 'leaf-handling')
  ELSE (SELECT public.current_factory_id()) IS NOT NULL END);
