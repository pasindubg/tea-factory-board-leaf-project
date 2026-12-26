-- Explicit allowlist. Add new resources only after their RLS and product rules.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public."BACKGROUND_JOB_RUNS",
  public."BACKGROUND_JOB_SCHEDULES",
  public."access_roles",
  public."auction_audit",
  public."auction_bundled_dispatch_invoices",
  public."auction_bundled_dispatches",
  public."auction_dispatch_bag_events",
  public."auction_dispatch_bags",
  public."auction_dispatch_lot_checks",
  public."auction_grade_aliases",
  public."auction_grades",
  public."auction_lot_sales",
  public."auction_lot_sales_current",
  public."auction_lots",
  public."auction_sales",
  public."auction_warehouses",
  public."bank_txns",
  public."broker_grade_thresholds",
  public."broker_rates",
  public."brokers",
  public."buyers",
  public."collectors",
  public."doc_imports",
  public."drivers",
  public."factories",
  public."invoice_number_prefixes",
  public."invoice_prefix_exceptions",
  public."line_drivers",
  public."lines",
  public."list_search_locks",
  public."list_search_states",
  public."lot_invoices",
  public."lots",
  public."marks",
  public."module_permissions",
  public."payment_lines",
  public."payment_settings",
  public."payments",
  public."price_rates",
  public."quality_tiers",
  public."request_types",
  public."role_page_permissions",
  public."sale_lines",
  public."settlement_charges",
  public."settlements",
  public."supplier_adjustments",
  public."supplier_messages",
  public."supplier_registration_counters",
  public."supplier_requests",
  public."supplier_tiers",
  public."suppliers",
  public.workforce_employment_types, public.workforce_departments, public.workforce_designations,
  public.workforce_locations, public.workforce_units, public.workforce_templates, public.workforce_fields,
  public.workforce_template_fields, public.workforce_activities, public.workforce_type_activities,
  public.workforce_performance_templates, public.workforce_indicators,
  public.workforce_pay_types,
  public.workforce_types, public.workforce_employees, public.workforce_shifts, public.payroll_rates, public.payroll_adjustments,
  public."tea_stock_reports",
  public."user_devices",
  public."user_profiles",
  public."users",
  public."valuations",
  public."vat_ledger",
  public."vehicles",
  public."weighings" TO authenticated;
GRANT SELECT ON public.workspace_settings, public.workspace_security_policies,
  public.workspace_module_grants TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, anon, anonymous;
GRANT SELECT, INSERT ON public.payroll_overrides, public.payroll_periods TO authenticated;
-- Preserve each migration's per-function grants; never expose privileged RPCs wholesale.
-- Queue claiming is cross-factory infrastructure, never a user-facing RPC.
REVOKE EXECUTE ON FUNCTION public.claim_background_job(text, integer) FROM PUBLIC, authenticated, anon, anonymous;
REVOKE EXECUTE ON FUNCTION public.get_email_for_login(text) FROM PUBLIC, authenticated, anon, anonymous;

GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;

-- Preserve migration-specific workspace restrictions after the broad grants above.
REVOKE INSERT, UPDATE, DELETE ON public.workspace_settings, public.workspace_module_grants,
  public.workspace_security_policies FROM authenticated;
REVOKE ALL ON public.workspace_settings, public.workspace_module_grants,
  public.workspace_security_policies FROM anon, anonymous;
REVOKE ALL ON public.workspace_policy_audit FROM anon, anonymous, authenticated;
REVOKE UPDATE, DELETE ON public.workspace_policy_audit FROM service_role;
REVOKE EXECUTE ON FUNCTION public.current_workspace_policy() FROM anonymous;

ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE ALL ON TABLES FROM authenticated, anon, anonymous;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO authenticated, anon, anonymous;
