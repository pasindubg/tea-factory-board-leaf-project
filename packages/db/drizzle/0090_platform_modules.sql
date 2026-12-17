-- Only the server connection can assume this role, after verifying a separate
-- Neon Auth identity. No access to factories, users, orders or business data.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'blm_module_operator') THEN
    CREATE ROLE blm_module_operator NOLOGIN NOINHERIT NOBYPASSRLS;
  END IF;
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'blm_module_operator'
    AND (rolcanlogin OR rolbypassrls OR rolsuper OR rolinherit)) OR
    pg_has_role('authenticated','blm_module_operator','MEMBER') THEN
    RAISE EXCEPTION 'Unsafe module operator role';
  END IF;
END $$;
GRANT blm_module_operator TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO blm_module_operator;
GRANT SELECT ON public.workspace_settings, public.workspace_module_grants TO blm_module_operator;
GRANT INSERT, DELETE ON public.workspace_module_grants TO blm_module_operator;
GRANT INSERT ON public.workspace_policy_audit TO blm_module_operator;
CREATE POLICY platform_settings ON public.workspace_settings FOR SELECT TO blm_module_operator
  USING (nullif(current_setting('blm.operator_id',true),'')::uuid IS NOT NULL);
CREATE POLICY platform_grants ON public.workspace_module_grants FOR ALL TO blm_module_operator
  USING (nullif(current_setting('blm.operator_id',true),'')::uuid IS NOT NULL)
  WITH CHECK (nullif(current_setting('blm.operator_id',true),'')::uuid IS NOT NULL);
CREATE POLICY platform_audit ON public.workspace_policy_audit FOR INSERT TO blm_module_operator
  WITH CHECK (relation = 'workspace_module_grants' AND operation IN ('INSERT','DELETE')
    AND database_role = current_user || '/' || nullif(current_setting('blm.operator_id',true),'')::uuid::text);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.record_workspace_policy_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO public.workspace_policy_audit (factory_id, relation, operation, database_role, before, after)
  VALUES (CASE WHEN TG_OP = 'DELETE' THEN OLD.factory_id ELSE NEW.factory_id END,
    TG_TABLE_NAME, TG_OP, CASE WHEN current_user = 'blm_module_operator'
      THEN current_user || '/' || nullif(current_setting('blm.operator_id',true),'')::uuid::text
      ELSE current_user END,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN NULL;
END $$;
