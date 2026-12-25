ALTER TABLE "workforce_template_fields" ADD COLUMN "editable" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_field_snapshot(tenant uuid, template uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'kind', f.kind, 'unit', CASE WHEN f.kind='Percentage' THEN '%' ELSE coalesce(u.name,'') END,
    'minimum', f.minimum, 'maximum', f.maximum, 'options', f.options,
    'required', tf.required, 'editable', tf.editable) ORDER BY tf.position, f.id),'[]'::jsonb)
  FROM public.workforce_template_fields tf
  JOIN public.workforce_fields f ON (f.factory_id,f.id)=(tf.factory_id,tf.field_id)
  LEFT JOIN public.workforce_units u ON (u.factory_id,u.id)=(f.factory_id,f.unit_id)
  WHERE tf.factory_id=tenant AND tf.template_id=template AND f.active
$$;

--> statement-breakpoint
-- Preserve captured values even through direct Data API updates.
CREATE FUNCTION public.workforce_guard_locked_fields() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE field jsonb;
BEGIN
  FOR field IN SELECT * FROM jsonb_array_elements(OLD.field_snapshot) LOOP
    IF field->>'editable' = 'false' AND (
      (NEW.worker_id, NEW.day, NEW.activity_id) IS DISTINCT FROM (OLD.worker_id, OLD.day, OLD.activity_id)
      OR NEW.measurements->(field->>'id') IS DISTINCT FROM OLD.measurements->(field->>'id')
    ) THEN
      RAISE EXCEPTION 'Locked reporting field: %',field->>'name' USING ERRCODE='23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.workforce_guard_locked_fields() FROM PUBLIC;
CREATE TRIGGER workforce_guard_locked_fields BEFORE UPDATE ON public.workforce_shifts
FOR EACH ROW EXECUTE FUNCTION public.workforce_guard_locked_fields();
