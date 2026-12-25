CREATE OR REPLACE FUNCTION public.estate_check_shift() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE assigned uuid; chosen_template uuid; employee_active boolean;
  historical boolean;
BEGIN
  SELECT w.type_id,w.active INTO assigned,employee_active FROM public.workforce_employees w
    WHERE w.factory_id=NEW.factory_id AND w.id=NEW.worker_id FOR UPDATE;
  IF assigned IS NULL THEN RAISE EXCEPTION 'Unknown employee' USING ERRCODE='23514'; END IF;
  historical := TG_OP='UPDATE' AND NEW.worker_id=OLD.worker_id AND NEW.day=OLD.day AND NEW.activity_id=OLD.activity_id;
  IF TG_OP='INSERT' OR NEW.worker_id<>OLD.worker_id OR NEW.day<>OLD.day THEN
    NEW.type_id:=assigned;
  ELSE NEW.type_id:=OLD.type_id;
  END IF;

  IF historical THEN
    -- Append new definitions only on edit. Existing measurements keep their original semantics.
    SELECT coalesce(ta.template_id,a.template_id) INTO chosen_template
    FROM public.workforce_type_activities ta
    JOIN public.workforce_activities a ON (ta.factory_id,ta.activity_id)=(a.factory_id,a.id)
    JOIN public.workforce_templates t ON t.factory_id=ta.factory_id AND t.id=coalesce(ta.template_id,a.template_id)
    WHERE ta.factory_id=NEW.factory_id AND ta.type_id=NEW.type_id AND ta.activity_id=NEW.activity_id
      AND ta.active AND a.active AND t.active;
    NEW.template_id:=coalesce(OLD.template_id,chosen_template);
    SELECT OLD.field_snapshot || coalesce(jsonb_agg(f ORDER BY pos),'[]'::jsonb) INTO NEW.field_snapshot
    FROM jsonb_array_elements(public.workforce_field_snapshot(NEW.factory_id,chosen_template)) WITH ORDINALITY AS incoming(f,pos)
    WHERE NOT EXISTS (SELECT FROM jsonb_array_elements(OLD.field_snapshot) prior WHERE prior->>'id'=f->>'id');
    NEW.crop:=OLD.crop;
    NEW.quality:=OLD.quality; NEW.leaf:=OLD.leaf; NEW.litres:=OLD.litres; NEW.latex:=OLD.latex; NEW.drc:=OLD.drc; NEW.scrap:=OLD.scrap;
  ELSE
    SELECT coalesce(ta.template_id,a.template_id) INTO chosen_template
    FROM public.workforce_type_activities ta JOIN public.workforce_activities a
      ON (ta.factory_id,ta.activity_id)=(a.factory_id,a.id)
    JOIN public.workforce_types t ON (ta.factory_id,ta.type_id)=(t.factory_id,t.id)
    WHERE ta.factory_id=NEW.factory_id AND ta.type_id=NEW.type_id AND ta.activity_id=NEW.activity_id AND ta.active AND a.active AND t.active;
    IF NOT FOUND OR NOT employee_active OR NEW.activity_id IS NULL THEN
      RAISE EXCEPTION 'Activity is unavailable for this employee type' USING ERRCODE='23514';
    END IF;
    IF chosen_template IS NOT NULL AND NOT EXISTS (SELECT FROM public.workforce_templates t WHERE t.factory_id=NEW.factory_id AND t.id=chosen_template AND t.active) THEN
      RAISE EXCEPTION 'Inactive reporting template' USING ERRCODE='23514';
    END IF;
    NEW.template_id:=chosen_template;
    NEW.field_snapshot:=public.workforce_field_snapshot(NEW.factory_id,chosen_template);
    NEW.crop:='General';
    NEW.quality:=NULL; NEW.leaf:=NULL; NEW.litres:=NULL; NEW.latex:=NULL; NEW.drc:=NULL; NEW.scrap:=NULL;
  END IF;
  PERFORM public.workforce_validate_measurements(NEW.field_snapshot,NEW.measurements);
  IF EXISTS (SELECT FROM public.workforce_shifts s WHERE s.factory_id=NEW.factory_id
    AND s.worker_id=NEW.worker_id AND s.day=NEW.day AND s.id<>NEW.id AND s.type_id<>NEW.type_id) THEN
    RAISE EXCEPTION 'Employee type changed during this work date' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT FROM public.workforce_shifts s WHERE s.factory_id=NEW.factory_id
    AND s.worker_id=NEW.worker_id AND s.id<>NEW.id AND s.day BETWEEN NEW.day-1 AND NEW.day+1
    AND (s.day-NEW.day)*1440+s.start_min < NEW.start_min+NEW.duration
    AND (s.day-NEW.day)*1440+s.start_min+s.duration > NEW.start_min) THEN
    RAISE EXCEPTION 'Overlapping shifts' USING ERRCODE='23P01';
  END IF;
  RETURN NEW;
END $$;
