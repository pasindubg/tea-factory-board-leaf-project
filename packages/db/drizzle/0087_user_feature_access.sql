ALTER TABLE "users" ADD COLUMN "web_pages" text[];--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mobile_flows" text[];
--> statement-breakpoint
-- Protect both the selections and the role which defines their ceiling.
CREATE FUNCTION public.guard_user_feature_access() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, public AS $$
BEGIN
  IF current_user = 'authenticated' AND public.current_user_role() IS DISTINCT FROM 'owner' THEN
    IF TG_OP = 'INSERT' OR NEW.web_pages IS DISTINCT FROM OLD.web_pages
      OR NEW.mobile_flows IS DISTINCT FROM OLD.mobile_flows
      OR NEW.role IS DISTINCT FROM OLD.role OR NEW.access_role_id IS DISTINCT FROM OLD.access_role_id THEN
      RAISE EXCEPTION 'Only a factory owner can configure account access.' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_user_feature_access BEFORE INSERT OR UPDATE ON public.users
  FOR EACH ROW EXECUTE FUNCTION public.guard_user_feature_access();
--> statement-breakpoint
ALTER POLICY stock_record ON public.tea_stock_reports WITH CHECK (
  factory_id = public.current_factory_id() AND reported_by = auth.uid() AND reported_at = now()
  AND (public.current_user_role() NOT IN ('driver','field_officer') OR public.device_is_bound())
  AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.active IS NOT FALSE
    AND coalesce('stock' = ANY(u.mobile_flows), u.role = 'stock_taker'))
  AND EXISTS (SELECT 1 FROM public.auction_grades g WHERE g.factory_id = tea_stock_reports.factory_id
    AND g.code = tea_stock_reports.grade AND g.active));
ALTER POLICY stock_read ON public.tea_stock_reports USING (
  factory_id = public.current_factory_id() AND EXISTS (SELECT 1 FROM public.users u WHERE u.id = auth.uid()
    AND u.active IS NOT FALSE AND (u.role = 'owner'
      OR (u.role IN ('manager','supervisor','accountant') AND coalesce('stock-reports' = ANY(u.web_pages), true))
      OR (reported_by = u.id AND coalesce('stock' = ANY(u.mobile_flows), u.role = 'stock_taker')))));

--> statement-breakpoint
-- A field user may also hold a Data API token. Enforce disabled mobile-only
-- workflows on their underlying records, including requests made outside the UI.
CREATE POLICY supplier_request_assignment ON public.supplier_requests AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.current_user_role() NOT IN ('supplier', 'driver') OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.active IS NOT FALSE
      AND (u.mobile_flows IS NULL OR (CASE u.role WHEN 'driver' THEN 'handovers' ELSE 'requests' END) = ANY(u.mobile_flows))
  ));
CREATE POLICY supplier_message_assignment ON public.supplier_messages AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.current_user_role() <> 'supplier' OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.active IS NOT FALSE
      AND (u.mobile_flows IS NULL OR 'messages' = ANY(u.mobile_flows))
  ));
CREATE POLICY registration_assignment ON public.suppliers AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (public.current_user_role() NOT IN ('field_officer','driver') OR EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = auth.uid() AND u.active IS NOT FALSE
      AND (u.mobile_flows IS NULL OR 'registration' = ANY(u.mobile_flows))
  ));
