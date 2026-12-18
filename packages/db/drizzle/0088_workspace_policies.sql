CREATE TABLE "workspace_module_grants" (
	"factory_id" uuid NOT NULL,
	"module" text NOT NULL,
	CONSTRAINT "workspace_module_grants_factory_id_module_pk" PRIMARY KEY("factory_id","module"),
	CONSTRAINT "workspace_module_known" CHECK ("workspace_module_grants"."module" in ('leaf-handling', 'auction', 'production', 'accounts'))
);
--> statement-breakpoint
CREATE TABLE "workspace_policy_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"relation" text NOT NULL,
	"operation" text NOT NULL,
	"database_role" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_security_policies" (
	"factory_id" uuid PRIMARY KEY NOT NULL,
	"require_mfa" boolean DEFAULT true NOT NULL,
	"require_device_approval" boolean DEFAULT true NOT NULL,
	"max_devices" integer DEFAULT 2 NOT NULL,
	"max_sessions" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "workspace_max_devices_positive" CHECK ("workspace_security_policies"."max_devices" > 0),
	CONSTRAINT "workspace_max_sessions_positive" CHECK ("workspace_security_policies"."max_sessions" > 0)
);
--> statement-breakpoint
CREATE TABLE "workspace_settings" (
	"factory_id" uuid PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workspace_settings_slug_unique" UNIQUE("slug"),
	CONSTRAINT "workspace_slug_format" CHECK ("workspace_settings"."slug" ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$')
);
--> statement-breakpoint
ALTER TABLE "workspace_module_grants" ADD CONSTRAINT "workspace_module_grants_factory_id_workspace_settings_factory_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."workspace_settings"("factory_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_policy_audit" ADD CONSTRAINT "workspace_policy_audit_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_security_policies" ADD CONSTRAINT "workspace_security_policies_factory_id_workspace_settings_factory_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."workspace_settings"("factory_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_policy_audit_factory_time" ON "workspace_policy_audit" USING btree ("factory_id","created_at");
--> statement-breakpoint
-- Only trusted provisioning roles can mutate these rows. Tenant-facing roles
-- have SELECT policies only, including after Neon refreshes table privileges.
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workspace_settings', 'workspace_module_grants', 'workspace_security_policies', 'workspace_policy_audit']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, authenticated, anon', tbl);
    IF tbl <> 'workspace_policy_audit' THEN
      EXECUTE format('GRANT SELECT ON public.%I TO authenticated', tbl);
      EXECUTE format('CREATE POLICY workspace_member_read ON public.%I FOR SELECT TO authenticated
        USING (factory_id = (SELECT public.current_factory_id()) AND EXISTS (
          SELECT 1 FROM public.users u WHERE u.id = (SELECT auth.uid())
            AND u.factory_id = %I.factory_id AND u.active IS TRUE
        ))', tbl, tbl);
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION public.record_workspace_policy_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO public.workspace_policy_audit (factory_id, relation, operation, database_role, before, after)
  VALUES (CASE WHEN TG_OP = 'DELETE' THEN OLD.factory_id ELSE NEW.factory_id END,
    TG_TABLE_NAME, TG_OP, current_user,
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION public.record_workspace_policy_change() FROM PUBLIC;
CREATE TRIGGER audit_workspace_settings AFTER INSERT OR UPDATE OR DELETE ON public.workspace_settings
FOR EACH ROW EXECUTE FUNCTION public.record_workspace_policy_change();
CREATE TRIGGER audit_workspace_grants AFTER INSERT OR UPDATE OR DELETE ON public.workspace_module_grants
FOR EACH ROW EXECUTE FUNCTION public.record_workspace_policy_change();
CREATE TRIGGER audit_workspace_security AFTER INSERT OR UPDATE OR DELETE ON public.workspace_security_policies
FOR EACH ROW EXECUTE FUNCTION public.record_workspace_policy_change();
--> statement-breakpoint
-- Backfill explicitly. The old guards treated a null active flag as active.
UPDATE public.users SET active = true WHERE active IS NULL;
INSERT INTO public.workspace_settings (factory_id, slug)
SELECT id, 'workspace-' || id::text FROM public.factories;
INSERT INTO public.workspace_module_grants (factory_id, module)
SELECT id, product FROM public.factories
CROSS JOIN (VALUES ('leaf-handling'), ('auction'), ('production'), ('accounts')) AS products(product);
INSERT INTO public.workspace_security_policies (factory_id, require_mfa, require_device_approval)
SELECT id, false, false FROM public.factories;
--> statement-breakpoint
-- This RPC has no caller-supplied identifier and uses invoker RLS on all reads.
CREATE FUNCTION public.current_workspace_policy() RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT jsonb_build_object('factory_id', w.factory_id, 'slug', w.slug,
    'modules', coalesce((
      SELECT jsonb_agg(g.module ORDER BY g.module)
      FROM public.workspace_module_grants g WHERE g.factory_id = w.factory_id
    ), '[]'::jsonb))
  FROM public.workspace_settings w
  JOIN public.workspace_security_policies p USING (factory_id)
  WHERE w.active AND w.factory_id = public.current_factory_id()
$$;
REVOKE ALL ON FUNCTION public.current_workspace_policy() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_workspace_policy() TO authenticated;
