ALTER TABLE "workforce_fields" DROP CONSTRAINT "field_kind";--> statement-breakpoint
ALTER TABLE "workforce_fields" ADD CONSTRAINT "field_kind" CHECK (kind in ('Decimal','Integer','Percentage','Text','Multiline text','Boolean','Date','Time','Date and time','Email','Phone','Choice'));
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
