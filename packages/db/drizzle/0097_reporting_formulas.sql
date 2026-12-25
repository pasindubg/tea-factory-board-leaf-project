ALTER TABLE public.workforce_template_fields ADD COLUMN formula text,
  ADD CONSTRAINT template_formula CHECK (formula is null or (editable and length(formula) between 1 and 4096 and cardinality(string_to_array(formula,' ')) <= 100));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_field_snapshot(tenant uuid, template uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'kind', f.kind, 'unit', CASE WHEN f.kind='Percentage' THEN '%' ELSE coalesce(u.name,'') END,
    'minimum', f.minimum, 'maximum', f.maximum, 'options', f.options,
    'required', tf.required, 'editable', tf.editable) || CASE WHEN tf.formula IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('formula',tf.formula) END ORDER BY tf.position, f.id),'[]'::jsonb)
  FROM public.workforce_template_fields tf
  JOIN public.workforce_fields f ON (f.factory_id,f.id)=(tf.factory_id,tf.field_id)
  LEFT JOIN public.workforce_units u ON (u.factory_id,u.id)=(f.factory_id,f.unit_id)
  WHERE tf.factory_id=tenant AND tf.template_id=template AND f.active
$$;

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workforce_validate_measurements(snapshot jsonb, measurements jsonb) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE field jsonb; value jsonb; key text; amount numeric;
  stack float8[]; token text; ref text; done text[] := ARRAY[]::text[];
  n integer; a float8; b float8;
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
    -- Evaluate bounded postfix tokens only. Never execute user-provided SQL.
    IF field->>'formula' IS NOT NULL THEN
      stack := ARRAY[]::float8[];
      IF field->>'kind' NOT IN ('Integer','Decimal','Percentage') THEN
        RAISE EXCEPTION 'Calculated fields must be numeric' USING ERRCODE='23514';
      END IF;
      FOREACH token IN ARRAY string_to_array(field->>'formula',' ') LOOP
        n := cardinality(stack);
        IF left(token,1)='@' THEN
          ref := substr(token,2);
          IF NOT EXISTS (SELECT FROM jsonb_array_elements(snapshot) f WHERE f->>'id'=ref
            AND f->>'kind' IN ('Integer','Decimal','Percentage')
            AND (f->>'formula' IS NULL OR ref=ANY(done))) THEN
            RAISE EXCEPTION 'Invalid formula dependency' USING ERRCODE='23514';
          END IF;
          IF measurements->>ref IS NULL THEN
            stack := ARRAY[NULL::float8];
            EXIT;
          END IF;
          stack := array_append(stack,(measurements->>ref)::float8);
        ELSIF token ~ '^([0-9]+([.][0-9]+)?|[.][0-9]+)$' THEN
          stack := array_append(stack,token::float8);
        ELSIF token='neg' AND n>=1 THEN
          stack[n] := -stack[n];
        ELSIF n>=2 AND token IN ('+','-','*','/') THEN
          a := stack[n-1]; b := stack[n];
          stack := stack[1:n-1];
          stack[n-1] := CASE token WHEN '+' THEN a+b WHEN '-' THEN a-b WHEN '*' THEN a*b ELSE a/b END;
        ELSE
          RAISE EXCEPTION 'Invalid reporting formula' USING ERRCODE='23514';
        END IF;
      END LOOP;
      IF cardinality(stack)<>1 OR (stack[1] IS NULL) <> (measurements->>(field->>'id') IS NULL)
        OR (measurements->>(field->>'id'))::numeric <> round((measurements->>(field->>'id'))::numeric,6)
        OR abs(stack[1] - (measurements->>(field->>'id'))::float8)>0.00000051 THEN
        RAISE EXCEPTION 'Incorrect calculated measurement' USING ERRCODE='23514';
      END IF;
      done := array_append(done,field->>'id');
    END IF;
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
      key := value #>> '{}';
      IF (field->>'kind'='Time' AND key !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')
        OR (field->>'kind'='Email' AND key !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$')
        OR (field->>'kind'='Phone' AND (key !~ '^\+?[0-9() .-]+$' OR length(regexp_replace(key,'[^0-9]','','g')) NOT BETWEEN 3 AND 15)) THEN
        RAISE EXCEPTION 'Invalid reporting value: %',field->>'name' USING ERRCODE='23514';
      END IF;
      IF field->>'kind'='Date and time' THEN
        IF key !~ '^\d{4}-\d{2}-\d{2}T([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
          RAISE EXCEPTION 'Invalid date and time' USING ERRCODE='23514';
        END IF;
        PERFORM left(key,10)::date;
      END IF;
      IF field->>'kind'='Date' THEN
        IF (value #>> '{}') !~ '^\d{4}-\d{2}-\d{2}$' THEN RAISE EXCEPTION 'Invalid date' USING ERRCODE='23514'; END IF;
        PERFORM (value #>> '{}')::date;
      END IF;
    END IF;
  END LOOP;
END $$;
