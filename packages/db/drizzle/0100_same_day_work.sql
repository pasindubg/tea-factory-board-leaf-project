-- Preserve old time entries, including locked history. New writes must fit one work date.
ALTER TABLE "workforce_shifts" DROP CONSTRAINT "estate_time";--> statement-breakpoint
ALTER TABLE "workforce_shifts" ADD CONSTRAINT "estate_time" CHECK (start_min between 0 and 1439 and duration between 1 and 1440 and start_min + duration <= 1440 and unpaid >= 0 and unpaid < duration) NOT VALID;
--> statement-breakpoint
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM public.workforce_shifts WHERE start_min + duration > 1440) THEN
    ALTER TABLE public.workforce_shifts VALIDATE CONSTRAINT estate_time;
  END IF;
END $$;
--> statement-breakpoint
-- Include start minutes in open reviews. Finalized snapshots are returned unchanged.
CREATE OR REPLACE FUNCTION public.payroll_review(period_start date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=pg_catalog SET timezone='UTC' AS $$
DECLARE tenant uuid := public.current_factory_id(); period_end date := period_start + interval '1 month';
  frozen public.payroll_periods; inputs jsonb;
BEGIN
  IF tenant IS NULL OR public.current_user_role() IS DISTINCT FROM 'owner'
    OR NOT coalesce((public.current_workspace_policy()->'modules') ?& ARRAY['employees','payroll'],false)
    OR period_start IS NULL OR extract(day from period_start)<>1 THEN
    RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO frozen FROM public.payroll_periods WHERE factory_id=tenant AND day=period_start;
  IF FOUND THEN RETURN frozen.snapshot || jsonb_build_object('closed',frozen.recorded_at,'closedBy',frozen.actor_id); END IF;
  SELECT jsonb_build_object(
    'employees',ARRAY(SELECT jsonb_build_object('id',id,'name',name,'type_id',type_id,'active',active,'code',code)
      FROM public.workforce_employees WHERE factory_id=tenant ORDER BY name,id),
    'types',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.workforce_types t WHERE factory_id=tenant ORDER BY name,id),
    'payTypes',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.workforce_pay_types t WHERE factory_id=tenant ORDER BY name,id),
    'shifts',ARRAY(SELECT jsonb_build_object('id',id,'worker_id',worker_id,'type_id',type_id,'day',day,
      'start_min',start_min,'duration',duration,'unpaid',unpaid,'wage',wage,'pay_type_id',pay_type_id)
      FROM public.workforce_shifts WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY day,id),
    'rates',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_rates t WHERE factory_id=tenant AND day<period_end ORDER BY day DESC,id),
    'adjustments',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_adjustments t WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY day DESC,id),
    'overrides',ARRAY(SELECT to_jsonb(t)-'factory_id' FROM public.payroll_overrides t WHERE factory_id=tenant AND day>=period_start AND day<period_end ORDER BY revision DESC,id)
  ) INTO inputs;
  RETURN inputs || jsonb_build_object('version',md5(inputs::text));
END $$;
REVOKE ALL ON FUNCTION public.payroll_review(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.payroll_review(date) TO authenticated;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.payroll_close() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog AS $$
BEGIN
  NEW.actor_id:=nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub';
  NEW.recorded_at:=clock_timestamp();
  NEW.snapshot:=public.payroll_review(NEW.day);
  IF NEW.factory_id IS DISTINCT FROM public.current_factory_id() OR NEW.snapshot ? 'closed'
    OR NEW.version IS DISTINCT FROM NEW.snapshot->>'version' THEN
    RAISE EXCEPTION 'Stale payroll' USING ERRCODE='P9006';
  END IF;
  IF EXISTS (SELECT FROM public.workforce_shifts
      WHERE factory_id=NEW.factory_id AND day>=NEW.day AND day<NEW.day+interval '1 month'
        AND start_min+duration>1440) THEN
    RAISE EXCEPTION 'Correct legacy overnight entries before closing' USING ERRCODE='P9010';
  END IF;
  IF jsonb_array_length(NEW.snapshot->'shifts')=0 OR EXISTS (
    WITH days AS (
      SELECT worker_id,type_id,day,pay_type_id,count(wage) AS wages FROM public.workforce_shifts
      WHERE factory_id=NEW.factory_id AND day>=NEW.day AND day<NEW.day+interval '1 month'
      GROUP BY worker_id,type_id,day,pay_type_id
    )
    SELECT FROM days d
    LEFT JOIN LATERAL (SELECT pay_type_id FROM public.payroll_overrides WHERE factory_id=NEW.factory_id
      AND worker_id=d.worker_id AND day=d.day ORDER BY revision DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (
      SELECT count(DISTINCT r.pay_type_id) AS choices,min(r.basis) AS basis FROM public.payroll_rates r
      WHERE r.factory_id=NEW.factory_id AND r.day<=d.day AND (r.worker_id=d.worker_id OR r.type_id=d.type_id)
      AND (r.pay_type_id=coalesce(o.pay_type_id,d.pay_type_id)
        OR (coalesce(o.pay_type_id,d.pay_type_id) IS NULL AND EXISTS (
          SELECT FROM public.workforce_pay_types p WHERE p.factory_id=r.factory_id AND p.id=r.pay_type_id AND p.active)))
    ) candidate ON true
    WHERE choices<>1 OR (o.pay_type_id IS NULL AND d.wages<>CASE WHEN basis='Ledger' THEN 1 ELSE 0 END)
  ) THEN RAISE EXCEPTION 'Incomplete payroll' USING ERRCODE='P9009'; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.payroll_close() FROM PUBLIC;
