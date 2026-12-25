ALTER TABLE "workforce_fields" DROP CONSTRAINT "field_kind";--> statement-breakpoint
ALTER TABLE "workforce_fields" ADD CONSTRAINT "percentage_range" CHECK (kind <> 'Percentage' or (unit_id is null and coalesce(minimum, 0) between 0 and 100 and coalesce(maximum, 100) between 0 and 100 and coalesce(minimum, 0) <= coalesce(maximum, 100)));--> statement-breakpoint
ALTER TABLE "workforce_fields" ADD CONSTRAINT "field_kind" CHECK (kind in ('Decimal','Integer','Percentage','Text','Boolean','Date','Choice'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_field_snapshot(tenant uuid, template uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'kind', f.kind, 'unit', CASE WHEN f.kind='Percentage' THEN '%' ELSE coalesce(u.name,'') END,
    'minimum', f.minimum, 'maximum', f.maximum, 'options', f.options,
    'required', tf.required) ORDER BY tf.position, f.id),'[]'::jsonb)
  FROM public.workforce_template_fields tf
  JOIN public.workforce_fields f ON (f.factory_id,f.id)=(tf.factory_id,tf.field_id)
  LEFT JOIN public.workforce_units u ON (u.factory_id,u.id)=(f.factory_id,f.unit_id)
  WHERE tf.factory_id=tenant AND tf.template_id=template AND f.active
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_validate_measurements(snapshot jsonb, measurements jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE field jsonb; value jsonb; key text; amount numeric;
BEGIN
  IF jsonb_typeof(measurements) <> 'object' OR jsonb_typeof(snapshot) <> 'array'
    OR octet_length(measurements::text) > 65536 THEN
    RAISE EXCEPTION 'Invalid reporting values' USING ERRCODE='23514';
  END IF;
  FOR key IN SELECT jsonb_object_keys(measurements) LOOP
    IF NOT EXISTS (SELECT FROM jsonb_array_elements(snapshot) f WHERE f->>'id'=key) THEN
      RAISE EXCEPTION 'Unknown reporting field' USING ERRCODE='23514';
    END IF;
  END LOOP;
  FOR field IN SELECT * FROM jsonb_array_elements(snapshot) LOOP
    value := measurements->(field->>'id');
    IF value IS NULL OR value='null'::jsonb THEN
      IF (field->>'required')::boolean THEN
        RAISE EXCEPTION 'Required reporting field: %',field->>'name' USING ERRCODE='23514';
      END IF;
      CONTINUE;
    END IF;
    IF field->>'kind' IN ('Integer','Decimal','Percentage') THEN
      IF jsonb_typeof(value)<>'number' THEN RAISE EXCEPTION 'Expected number' USING ERRCODE='23514'; END IF;
      amount := (value #>> '{}')::numeric;
      IF abs(amount)>1000000000 OR (field->>'kind'='Integer' AND amount<>trunc(amount))
        OR (field->>'kind'='Percentage' AND (amount<0 OR amount>100))
        OR amount < (field->>'minimum')::numeric OR amount > (field->>'maximum')::numeric THEN
        RAISE EXCEPTION 'Reporting field out of range: %',field->>'name' USING ERRCODE='23514';
      END IF;
    ELSIF field->>'kind'='Boolean' THEN
      IF jsonb_typeof(value)<>'boolean' THEN RAISE EXCEPTION 'Expected yes/no' USING ERRCODE='23514'; END IF;
    ELSE
      IF jsonb_typeof(value)<>'string' OR length(btrim(value #>> '{}')) NOT BETWEEN 1 AND 1000 THEN
        RAISE EXCEPTION 'Invalid text value' USING ERRCODE='23514';
      END IF;
      IF field->>'kind'='Choice' AND NOT (field->'options' ? (value #>> '{}')) THEN
        RAISE EXCEPTION 'Invalid reporting choice' USING ERRCODE='23514';
      END IF;
      IF field->>'kind'='Date' THEN
        IF (value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Invalid date' USING ERRCODE='23514'; END IF;
        PERFORM (value #>> '{}')::date;
      END IF;
    END IF;
  END LOOP;
END $$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_check_indicator() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE field_kind text;
BEGIN
  IF NEW.field_id IS NOT NULL THEN
    SELECT kind INTO field_kind FROM public.workforce_fields WHERE factory_id=NEW.factory_id AND id=NEW.field_id;
    IF field_kind IS NULL OR (NEW.operation='PassRate' AND field_kind<>'Boolean')
      OR (NEW.operation<>'PassRate' AND field_kind NOT IN ('Decimal','Integer','Percentage')) THEN
      RAISE EXCEPTION 'Measurement is incompatible with the calculation' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.second_field_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.workforce_fields
    WHERE factory_id=NEW.factory_id AND id=NEW.second_field_id AND kind IN ('Decimal','Integer','Percentage')) THEN
    RAISE EXCEPTION 'Second measurement must be numeric' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
