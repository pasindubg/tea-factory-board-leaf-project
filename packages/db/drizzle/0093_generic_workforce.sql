CREATE TABLE "workforce_type_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"type_id" uuid NOT NULL,
	"activity_id" uuid NOT NULL,
	"template_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_type_activities_factory_id_type_id_activity_id_unique" UNIQUE("factory_id","type_id","activity_id")
);
--> statement-breakpoint
CREATE TABLE "workforce_activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"template_id" uuid,
	CONSTRAINT "workforce_activities_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_activities_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_activities"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_departments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_departments_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_departments_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_departments"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_designations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_designations_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_designations_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_designations"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_employment_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_employment_types_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_employment_types_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_employment_types"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_locations_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_locations_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_locations"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_indicators" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"template_id" uuid NOT NULL,
	"activity_id" uuid,
	"operation" text NOT NULL,
	"field_id" uuid,
	"second_field_id" uuid,
	"factor" numeric DEFAULT '1' NOT NULL,
	"direction" text DEFAULT 'Higher' NOT NULL,
	"unit" text DEFAULT '' NOT NULL,
	CONSTRAINT "workforce_indicators_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_indicators_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_indicators"."name")) between 1 and 100),
	CONSTRAINT "indicator_operation" CHECK (operation in ('Hours','Days','Count','Sum','Average','PerHour','PerDay','Ratio','ProductSum','WeightedAverage','PassRate')),
	CONSTRAINT "indicator_fields" CHECK ((field_id is null) = (operation in ('Hours','Days','Count')) and (second_field_id is not null) = (operation in ('Ratio','ProductSum','WeightedAverage')) and (second_field_id is null or second_field_id <> field_id)),
	CONSTRAINT "indicator_factor" CHECK (factor > 0 and factor <= 1000000 and direction in ('Higher','Lower','None'))
);
--> statement-breakpoint
CREATE TABLE "workforce_performance_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_performance_templates_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_performance_templates_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_performance_templates"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"kind" text NOT NULL,
	"unit_id" uuid,
	"minimum" numeric,
	"maximum" numeric,
	"options" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	CONSTRAINT "workforce_fields_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_fields_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_fields"."name")) between 1 and 100),
	CONSTRAINT "field_kind" CHECK (kind in ('Decimal','Integer','Text','Boolean','Date','Choice')),
	CONSTRAINT "field_range" CHECK (minimum <= maximum and abs(minimum) <= 1000000000 and abs(maximum) <= 1000000000),
	CONSTRAINT "field_options" CHECK ((kind = 'Choice' and cardinality(options) between 1 and 100) or (kind <> 'Choice' and cardinality(options) = 0))
);
--> statement-breakpoint
CREATE TABLE "workforce_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_templates_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_templates_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_templates"."name")) between 1 and 100)
);
--> statement-breakpoint
CREATE TABLE "workforce_template_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"field_id" uuid NOT NULL,
	"required" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "workforce_template_fields_factory_id_template_id_field_id_unique" UNIQUE("factory_id","template_id","field_id"),
	CONSTRAINT "template_field_position" CHECK (position between 0 and 9999)
);
--> statement-breakpoint
CREATE TABLE "workforce_units" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"factory_id" uuid NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "workforce_units_factory_id_id_unique" UNIQUE("factory_id","id"),
	CONSTRAINT "workforce_units_factory_id_name_unique" UNIQUE("factory_id","name"),
	CONSTRAINT "name_present" CHECK (length(trim("workforce_units"."name")) between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "workforce_shifts" DROP CONSTRAINT "estate_yield";--> statement-breakpoint
ALTER TABLE "workforce_types" ALTER COLUMN "general" SET DEFAULT true;--> statement-breakpoint
ALTER TABLE "workforce_types" ALTER COLUMN "tea" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "workforce_types" ALTER COLUMN "rubber" SET DEFAULT false;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ALTER COLUMN "crop" SET DEFAULT 'General';--> statement-breakpoint
ALTER TABLE "workforce_types" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD COLUMN "activity_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD COLUMN "template_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD COLUMN "field_snapshot" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD COLUMN "measurements" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "code" text;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "employment_type_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "department_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "designation_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "location_id" uuid;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD COLUMN "joined_on" date;--> statement-breakpoint
ALTER TABLE "workforce_type_activities" ADD CONSTRAINT "workforce_type_activities_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_type_activities" ADD CONSTRAINT "workforce_type_activities_factory_id_type_id_workforce_types_factory_id_id_fk" FOREIGN KEY ("factory_id","type_id") REFERENCES "public"."workforce_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_type_activities" ADD CONSTRAINT "workforce_type_activities_factory_id_activity_id_workforce_activities_factory_id_id_fk" FOREIGN KEY ("factory_id","activity_id") REFERENCES "public"."workforce_activities"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_type_activities" ADD CONSTRAINT "workforce_type_activities_factory_id_template_id_workforce_templates_factory_id_id_fk" FOREIGN KEY ("factory_id","template_id") REFERENCES "public"."workforce_templates"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_activities" ADD CONSTRAINT "workforce_activities_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_activities" ADD CONSTRAINT "workforce_activities_factory_id_template_id_workforce_templates_factory_id_id_fk" FOREIGN KEY ("factory_id","template_id") REFERENCES "public"."workforce_templates"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_departments" ADD CONSTRAINT "workforce_departments_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_designations" ADD CONSTRAINT "workforce_designations_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employment_types" ADD CONSTRAINT "workforce_employment_types_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_locations" ADD CONSTRAINT "workforce_locations_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_indicators" ADD CONSTRAINT "workforce_indicators_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_indicators" ADD CONSTRAINT "workforce_indicators_factory_id_template_id_workforce_performance_templates_factory_id_id_fk" FOREIGN KEY ("factory_id","template_id") REFERENCES "public"."workforce_performance_templates"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_indicators" ADD CONSTRAINT "workforce_indicators_factory_id_activity_id_workforce_activities_factory_id_id_fk" FOREIGN KEY ("factory_id","activity_id") REFERENCES "public"."workforce_activities"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_indicators" ADD CONSTRAINT "workforce_indicators_factory_id_field_id_workforce_fields_factory_id_id_fk" FOREIGN KEY ("factory_id","field_id") REFERENCES "public"."workforce_fields"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_indicators" ADD CONSTRAINT "workforce_indicators_factory_id_second_field_id_workforce_fields_factory_id_id_fk" FOREIGN KEY ("factory_id","second_field_id") REFERENCES "public"."workforce_fields"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_performance_templates" ADD CONSTRAINT "workforce_performance_templates_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_fields" ADD CONSTRAINT "workforce_fields_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_fields" ADD CONSTRAINT "workforce_fields_factory_id_unit_id_workforce_units_factory_id_id_fk" FOREIGN KEY ("factory_id","unit_id") REFERENCES "public"."workforce_units"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_templates" ADD CONSTRAINT "workforce_templates_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_template_fields" ADD CONSTRAINT "workforce_template_fields_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_template_fields" ADD CONSTRAINT "workforce_template_fields_factory_id_template_id_workforce_templates_factory_id_id_fk" FOREIGN KEY ("factory_id","template_id") REFERENCES "public"."workforce_templates"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_template_fields" ADD CONSTRAINT "workforce_template_fields_factory_id_field_id_workforce_fields_factory_id_id_fk" FOREIGN KEY ("factory_id","field_id") REFERENCES "public"."workforce_fields"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_units" ADD CONSTRAINT "workforce_units_factory_id_factories_id_fk" FOREIGN KEY ("factory_id") REFERENCES "public"."factories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_activity_id_workforce_activities_factory_id_id_fk" FOREIGN KEY ("factory_id","activity_id") REFERENCES "public"."workforce_activities"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "workforce_shifts_factory_id_template_id_workforce_templates_factory_id_id_fk" FOREIGN KEY ("factory_id","template_id") REFERENCES "public"."workforce_templates"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_employment_type_id_workforce_employment_types_factory_id_id_fk" FOREIGN KEY ("factory_id","employment_type_id") REFERENCES "public"."workforce_employment_types"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_department_id_workforce_departments_factory_id_id_fk" FOREIGN KEY ("factory_id","department_id") REFERENCES "public"."workforce_departments"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_designation_id_workforce_designations_factory_id_id_fk" FOREIGN KEY ("factory_id","designation_id") REFERENCES "public"."workforce_designations"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_location_id_workforce_locations_factory_id_id_fk" FOREIGN KEY ("factory_id","location_id") REFERENCES "public"."workforce_locations"("factory_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workforce_employees" ADD CONSTRAINT "workforce_employees_factory_id_code_unique" UNIQUE("factory_id","code");--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "estate_yield" CHECK (length(trim(task)) between 1 and 100 and wage >= 0 and
  (activity_id is not null or (crop='Tea' and quality is not null and quality between 1 and 10 and leaf>=0 and litres is null and latex is null and drc is null and scrap is null)
  or (crop='General' and quality is null and leaf is null and litres is null and latex is null and drc is null and scrap is null) or (crop='Rubber' and quality is null and leaf is null and litres>=0 and latex>=0 and drc between 0 and 100 and scrap>=0 and (latex is null)=(drc is null))));
--> statement-breakpoint
-- Keep the grants and tenant boundary of the original workforce module.
DO $$
DECLARE tbl text;
DECLARE predicate text := 'factory_id = (select public.current_factory_id()) and (select public.current_user_role()) = ''owner'' and (select (public.current_workspace_policy()->''modules'') ? ''employees'')';
BEGIN
  FOREACH tbl IN ARRAY ARRAY['workforce_employment_types','workforce_departments','workforce_designations','workforce_locations',
    'workforce_units','workforce_templates','workforce_fields','workforce_template_fields','workforce_activities','workforce_type_activities',
    'workforce_performance_templates','workforce_indicators'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',tbl);
    EXECUTE format('REVOKE ALL ON public.%I FROM public,anon,authenticated',tbl);
    EXECUTE format('CREATE POLICY factory_isolation ON public.%I FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',tbl,predicate,predicate);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated',tbl);
  END LOOP;
END $$;
--> statement-breakpoint
-- Reporting configuration is copied into each entry. Subsequent changes to a
-- template never change the meaning or validation of a previously saved entry.
CREATE FUNCTION public.workforce_field_snapshot(tenant uuid, template uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'name', f.name, 'kind', f.kind, 'unit', coalesce(u.name,''),
    'minimum', f.minimum, 'maximum', f.maximum, 'options', f.options,
    'required', tf.required) ORDER BY tf.position, f.id),'[]'::jsonb)
  FROM public.workforce_template_fields tf
  JOIN public.workforce_fields f ON (f.factory_id,f.id)=(tf.factory_id,tf.field_id)
  LEFT JOIN public.workforce_units u ON (u.factory_id,u.id)=(f.factory_id,f.unit_id)
  WHERE tf.factory_id=tenant AND tf.template_id=template AND f.active
$$;
REVOKE ALL ON FUNCTION public.workforce_field_snapshot(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workforce_field_snapshot(uuid,uuid) TO authenticated;
--> statement-breakpoint
-- Convert legacy tenant configurations only. Blank businesses remain blank.
-- All original IDs, task descriptions, rate history and measurement columns
-- survive the migration. The new runtime uses activity IDs and typed values.
DROP TRIGGER estate_check_shift ON public.workforce_shifts;
DO $$
DECLARE tenant uuid; tea_template uuid; rubber_template uuid;
  tea_activity uuid; rubber_activity uuid; general_activity uuid;
  field_id uuid; metric_template uuid; kg_unit uuid; litre_unit uuid; percent_unit uuid;
  leaf_id uuid; quality_id uuid; latex_id uuid; drc_id uuid; litres_id uuid; scrap_id uuid;
  field_row record;
BEGIN
  FOR tenant IN SELECT DISTINCT factory_id FROM public.workforce_types LOOP
    tea_template:=NULL; rubber_template:=NULL; tea_activity:=NULL; rubber_activity:=NULL; general_activity:=NULL;
    IF EXISTS (SELECT FROM public.workforce_types WHERE factory_id=tenant AND (tea OR rubber))
      OR EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=tenant AND crop IN ('Tea','Rubber')) THEN
    INSERT INTO public.workforce_units(factory_id,name) VALUES (tenant,'kg') RETURNING id INTO kg_unit;
    INSERT INTO public.workforce_units(factory_id,name) VALUES (tenant,'L') RETURNING id INTO litre_unit;
    INSERT INTO public.workforce_units(factory_id,name) VALUES (tenant,'%') RETURNING id INTO percent_unit;
    END IF;
    IF EXISTS (SELECT FROM public.workforce_types WHERE factory_id=tenant AND tea) OR EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=tenant AND crop='Tea') THEN
    INSERT INTO public.workforce_templates(factory_id,name) VALUES (tenant,'Leaf reporting') RETURNING id INTO tea_template;
    INSERT INTO public.workforce_activities(factory_id,name,template_id) VALUES (tenant,'Tea work',tea_template) RETURNING id INTO tea_activity;
    END IF;
    IF EXISTS (SELECT FROM public.workforce_types WHERE factory_id=tenant AND rubber) OR EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=tenant AND crop='Rubber') THEN
    INSERT INTO public.workforce_templates(factory_id,name) VALUES (tenant,'Latex reporting') RETURNING id INTO rubber_template;
    INSERT INTO public.workforce_activities(factory_id,name,template_id) VALUES (tenant,'Rubber work',rubber_template) RETURNING id INTO rubber_activity;
    END IF;
    IF EXISTS (SELECT FROM public.workforce_types WHERE factory_id=tenant AND general) OR EXISTS (SELECT FROM public.workforce_shifts WHERE factory_id=tenant AND crop='General') THEN
    INSERT INTO public.workforce_activities(factory_id,name) VALUES (tenant,'General duties') RETURNING id INTO general_activity;
    END IF;
    FOR field_row IN SELECT * FROM (VALUES
      ('Leaf weight','Decimal',kg_unit,0,999999,tea_template,false,1),
      ('Quality score','Integer',NULL::uuid,1,10,tea_template,true,2),
      ('Latex weight','Decimal',kg_unit,0,999999,rubber_template,false,1),
      ('Latex volume','Decimal',litre_unit,0,999999,rubber_template,false,2),
      ('Dry rubber content','Decimal',percent_unit,0,100,rubber_template,false,3),
      ('Scrap weight','Decimal',kg_unit,0,999999,rubber_template,false,4)
    ) AS v(name,kind,unit,min,max,template,required,position) WHERE template IS NOT NULL LOOP
      INSERT INTO public.workforce_fields(factory_id,name,kind,unit_id,minimum,maximum)
      VALUES (tenant,field_row.name,field_row.kind,field_row.unit,field_row.min,field_row.max) RETURNING id INTO field_id;
      INSERT INTO public.workforce_template_fields(factory_id,template_id,field_id,required,position)
      VALUES (tenant,field_row.template,field_id,field_row.required,field_row.position);
      CASE field_row.name
        WHEN 'Leaf weight' THEN leaf_id:=field_id;
        WHEN 'Quality score' THEN quality_id:=field_id;
        WHEN 'Latex weight' THEN latex_id:=field_id;
        WHEN 'Latex volume' THEN litres_id:=field_id;
        WHEN 'Dry rubber content' THEN drc_id:=field_id;
        WHEN 'Scrap weight' THEN scrap_id:=field_id;
      END CASE;
    END LOOP;

    INSERT INTO public.workforce_type_activities(factory_id,type_id,activity_id)
    SELECT tenant,id,general_activity FROM public.workforce_types WHERE factory_id=tenant AND general
    UNION ALL SELECT tenant,id,tea_activity FROM public.workforce_types WHERE factory_id=tenant AND tea
    UNION ALL SELECT tenant,id,rubber_activity FROM public.workforce_types WHERE factory_id=tenant AND rubber;

    UPDATE public.workforce_shifts SET
      activity_id=CASE crop WHEN 'Tea' THEN tea_activity WHEN 'Rubber' THEN rubber_activity ELSE general_activity END,
      template_id=CASE crop WHEN 'Tea' THEN tea_template WHEN 'Rubber' THEN rubber_template ELSE NULL END,
      field_snapshot=public.workforce_field_snapshot(tenant,CASE crop WHEN 'Tea' THEN tea_template WHEN 'Rubber' THEN rubber_template ELSE NULL END),
      measurements=CASE crop
        WHEN 'Tea' THEN jsonb_strip_nulls(jsonb_build_object(leaf_id::text,leaf,quality_id::text,quality))
        WHEN 'Rubber' THEN jsonb_strip_nulls(jsonb_build_object(latex_id::text,latex,litres_id::text,litres,drc_id::text,drc,scrap_id::text,scrap))
        ELSE '{}'::jsonb END
    WHERE factory_id=tenant;

    IF tea_activity IS NOT NULL THEN
    INSERT INTO public.workforce_performance_templates(factory_id,name) VALUES (tenant,'Leaf productivity') RETURNING id INTO metric_template;
    INSERT INTO public.workforce_indicators(factory_id,name,template_id,activity_id,operation,field_id,unit)
    VALUES (tenant,'Total leaf',metric_template,tea_activity,'Sum',leaf_id,'kg'),
      (tenant,'Leaf per hour',metric_template,tea_activity,'PerHour',leaf_id,'kg/h'),
      (tenant,'Average quality',metric_template,tea_activity,'Average',quality_id,'points');
    END IF;
    IF rubber_activity IS NOT NULL THEN
    INSERT INTO public.workforce_performance_templates(factory_id,name) VALUES (tenant,'Latex productivity') RETURNING id INTO metric_template;
    INSERT INTO public.workforce_indicators(factory_id,name,template_id,activity_id,operation,field_id,second_field_id,factor,unit)
    VALUES (tenant,'Dry output',metric_template,rubber_activity,'ProductSum',latex_id,drc_id,0.01,'kg'),
      (tenant,'Weighted dry content',metric_template,rubber_activity,'WeightedAverage',drc_id,latex_id,1,'%'),
      (tenant,'Latex volume',metric_template,rubber_activity,'Sum',litres_id,NULL,1,'L'),
      (tenant,'Scrap',metric_template,rubber_activity,'Sum',scrap_id,NULL,1,'kg');
    END IF;
  END LOOP;
END $$;
--> statement-breakpoint
-- Validate values at the database boundary even for direct Data API requests.
CREATE FUNCTION public.workforce_validate_measurements(snapshot jsonb, measurements jsonb) RETURNS void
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
    IF field->>'kind' IN ('Integer','Decimal') THEN
      IF jsonb_typeof(value)<>'number' THEN RAISE EXCEPTION 'Expected number' USING ERRCODE='23514'; END IF;
      amount := (value #>> '{}')::numeric;
      IF abs(amount)>1000000000 OR (field->>'kind'='Integer' AND amount<>trunc(amount))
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
REVOKE ALL ON FUNCTION public.workforce_validate_measurements(jsonb,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.workforce_validate_measurements(jsonb,jsonb) TO authenticated;
--> statement-breakpoint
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
    NEW.template_id:=OLD.template_id;
    NEW.field_snapshot:=OLD.field_snapshot;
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
CREATE TRIGGER estate_check_shift BEFORE INSERT OR UPDATE ON public.workforce_shifts
FOR EACH ROW EXECUTE FUNCTION public.estate_check_shift();
--> statement-breakpoint
-- Changing numeric meaning would silently mix incompatible historical values.
-- A new field should be created when its data type or unit changes.
CREATE FUNCTION public.workforce_keep_field_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.kind IS DISTINCT FROM OLD.kind OR NEW.unit_id IS DISTINCT FROM OLD.unit_id THEN
    RAISE EXCEPTION 'Create a new field to change its data type or unit' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.workforce_keep_field_identity() FROM PUBLIC;
CREATE TRIGGER workforce_keep_field_identity BEFORE UPDATE ON public.workforce_fields
FOR EACH ROW EXECUTE FUNCTION public.workforce_keep_field_identity();

--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.workspace_search_product(scope text) RETURNS text
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT CASE
    WHEN scope IN ('workforce.types','workforce.employees','workforce.shifts','workforce.attendance','workforce.tea','workforce.rubber', 'workforce.employment-types', 'workforce.departments', 'workforce.designations', 'workforce.locations', 'workforce.units', 'workforce.fields', 'workforce.templates', 'workforce.template-fields', 'workforce.activities', 'workforce.type-activities', 'workforce.performance-templates', 'workforce.indicators', 'workforce.performance') THEN 'employees'
    WHEN scope IN ('workforce.rates','workforce.adjustments','workforce.monthly','workforce.daily','workforce.categories') THEN 'payroll'
    WHEN scope IN ('users.accounts', 'users.roles', 'users.role-page-permissions', 'users.staff-directory', 'users.devices') THEN 'core'
    WHEN scope IN ('payment-statement-lines', 'dashboard-collector-intake', 'dashboard-recent-weighings', 'leaf.suppliers', 'leaf.collectors', 'leaf.vehicles', 'leaf.drivers', 'leaf.lines', 'leaf.line-drivers', 'communications.sent-messages', 'communications.supplier-requests', 'payments.adjustments', 'payments.tier-assignments', 'payments.quality-tiers', 'payments.base-rates', 'payments.statements', 'leaf.weighings') THEN 'leaf-handling'
    WHEN scope IN ('stock.reports') THEN 'production'
    WHEN scope IN ('acknowledgement-reconciliation', 'auction-by-sale', 'contract-lines', 'acknowledgement-orphan-resolver', 'workflow-audit-ack', 'settlement-status', 'bank-credit-resolver', 'workflow-audit-bank', 'valuation-lines', 'reconciliation-brokers', 'auction-sale-documents', 'auction-sales-overview', 'dispatches-in-sale', 'dispatch-detail-invoices', 'auction-sales-side-list', 'auction-documents-side-list', 'framework.background-jobs', 'auction.brokers', 'auction.marks', 'auction.broker-rates', 'auction.grades', 'auction.invoice-prefixes', 'auction.prefix-approvals', 'auction.warehouses', 'auction.broker-grade-thresholds', 'auction.sale-lines', 'auction.dispatches', 'auction.dispatch-lots', 'auction.reprint-overview', 'auction.invoice-overview', 'auction.dispatch-bags', 'auction.dispatch-progress', 'auction.physical-dispatches', 'auction.sales-side-list', 'auction.documents-side-list', 'auction.eligible-broker-invoices') THEN 'auction'
    WHEN scope ~ '^(acknowledgement-candidates|bank-settlement-candidates|reconciliation-doctypes|dispatch-bag-preview)-[a-fA-F0-9-]{36}$' THEN 'auction'
    ELSE NULL END
$$;

--> statement-breakpoint
CREATE FUNCTION public.workforce_check_indicator() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
DECLARE field_kind text;
BEGIN
  IF NEW.field_id IS NOT NULL THEN
    SELECT kind INTO field_kind FROM public.workforce_fields WHERE factory_id=NEW.factory_id AND id=NEW.field_id;
    IF field_kind IS NULL OR (NEW.operation='PassRate' AND field_kind<>'Boolean')
      OR (NEW.operation<>'PassRate' AND field_kind NOT IN ('Decimal','Integer')) THEN
      RAISE EXCEPTION 'Measurement is incompatible with the calculation' USING ERRCODE='23514';
    END IF;
  END IF;
  IF NEW.second_field_id IS NOT NULL AND NOT EXISTS (SELECT FROM public.workforce_fields
    WHERE factory_id=NEW.factory_id AND id=NEW.second_field_id AND kind IN ('Decimal','Integer')) THEN
    RAISE EXCEPTION 'Second measurement must be numeric' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.workforce_check_indicator() FROM PUBLIC;
CREATE TRIGGER workforce_check_indicator BEFORE INSERT OR UPDATE ON public.workforce_indicators
FOR EACH ROW EXECUTE FUNCTION public.workforce_check_indicator();
