-- The current queue contains only dispatch imports. Unknown job keys stay closed.
ALTER POLICY workspace_product ON public."BACKGROUND_JOB_RUNS" USING (factory_id = (SELECT public.current_factory_id()) AND job_key = 'auction.dispatch-import' AND (SELECT (public.current_workspace_policy()->'modules') ? 'auction')) WITH CHECK (factory_id = (SELECT public.current_factory_id()) AND job_key = 'auction.dispatch-import' AND (SELECT (public.current_workspace_policy()->'modules') ? 'auction'));
ALTER POLICY workspace_product ON public."BACKGROUND_JOB_SCHEDULES" USING (factory_id = (SELECT public.current_factory_id()) AND job_key = 'auction.dispatch-import' AND (SELECT (public.current_workspace_policy()->'modules') ? 'auction')) WITH CHECK (factory_id = (SELECT public.current_factory_id()) AND job_key = 'auction.dispatch-import' AND (SELECT (public.current_workspace_policy()->'modules') ? 'auction'));
--> statement-breakpoint
CREATE FUNCTION public.workspace_search_product(scope text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN scope IN ('users.accounts', 'users.roles', 'users.role-page-permissions', 'users.staff-directory', 'users.devices') THEN 'core'
    WHEN scope IN ('payment-statement-lines', 'dashboard-collector-intake', 'dashboard-recent-weighings', 'leaf.suppliers', 'leaf.collectors', 'leaf.vehicles', 'leaf.drivers', 'leaf.lines', 'leaf.line-drivers', 'communications.sent-messages', 'communications.supplier-requests', 'payments.adjustments', 'payments.tier-assignments', 'payments.quality-tiers', 'payments.base-rates', 'payments.statements', 'leaf.weighings') THEN 'leaf-handling'
    WHEN scope IN ('stock.reports') THEN 'production'
    WHEN scope IN ('acknowledgement-reconciliation', 'auction-by-sale', 'contract-lines', 'acknowledgement-orphan-resolver', 'workflow-audit-ack', 'settlement-status', 'bank-credit-resolver', 'workflow-audit-bank', 'valuation-lines', 'reconciliation-brokers', 'auction-sale-documents', 'auction-sales-overview', 'dispatches-in-sale', 'dispatch-detail-invoices', 'auction-sales-side-list', 'auction-documents-side-list', 'framework.background-jobs', 'auction.brokers', 'auction.marks', 'auction.broker-rates', 'auction.grades', 'auction.invoice-prefixes', 'auction.prefix-approvals', 'auction.warehouses', 'auction.broker-grade-thresholds', 'auction.sale-lines', 'auction.dispatches', 'auction.dispatch-lots', 'auction.reprint-overview', 'auction.invoice-overview', 'auction.dispatch-bags', 'auction.dispatch-progress', 'auction.physical-dispatches', 'auction.sales-side-list', 'auction.documents-side-list', 'auction.eligible-broker-invoices') THEN 'auction'
    WHEN scope ~ '^(acknowledgement-candidates|bank-settlement-candidates|reconciliation-doctypes|dispatch-bag-preview)-[a-fA-F0-9-]{36}$' THEN 'auction'
    ELSE NULL END
$$;
CREATE POLICY workspace_search ON public.list_search_states AS RESTRICTIVE FOR ALL TO authenticated
USING (factory_id = (SELECT public.current_factory_id()) AND
  (public.workspace_search_product(list_scope) = 'core' OR
   (SELECT public.current_workspace_policy()->'modules') ? public.workspace_search_product(list_scope)));
CREATE POLICY workspace_search ON public.list_search_locks AS RESTRICTIVE FOR ALL TO authenticated
USING (factory_id = (SELECT public.current_factory_id()) AND
  (public.workspace_search_product(list_scope) = 'core' OR
   (SELECT public.current_workspace_policy()->'modules') ? public.workspace_search_product(list_scope)));
--> statement-breakpoint
-- Stop future tables inheriting blanket tenant rights before they have a policy.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM authenticated,anon;
