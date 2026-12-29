-- Disposable synthetic PostgreSQL only. Never installed by the app or worker.
DO $$ BEGIN
  IF current_database() <> 'blm_replay' OR to_regclass('public.users') IS NOT NULL
    THEN RAISE EXCEPTION 'Expected empty replay database'; END IF;
END $$;
CREATE SCHEMA replay;
REVOKE ALL ON SCHEMA replay FROM PUBLIC;
CREATE ROLE blm_replay_runner NOLOGIN NOBYPASSRLS;
GRANT USAGE ON SCHEMA replay TO blm_replay_runner;

CREATE TABLE replay.factories (id uuid PRIMARY KEY, label text NOT NULL);
CREATE TABLE replay.revisions (
  factory_id uuid NOT NULL REFERENCES replay.factories,
  connection_id uuid NOT NULL, revision integer NOT NULL CHECK (revision > 0),
  plan jsonb NOT NULL CHECK (octet_length(plan::text) <= 8192),
  mapping jsonb NOT NULL CHECK (octet_length(mapping::text) <= 8192),
  PRIMARY KEY (factory_id, connection_id, revision)
);
CREATE FUNCTION replay.immutable_revision() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  RAISE EXCEPTION 'Create a new revision';
END $$;
CREATE TRIGGER immutable_revision BEFORE UPDATE OR DELETE ON replay.revisions
  FOR EACH ROW EXECUTE FUNCTION replay.immutable_revision();
CREATE TABLE replay.bindings (
  factory_id uuid NOT NULL REFERENCES replay.factories,
  connection_id uuid NOT NULL, revision integer NOT NULL,
  login name NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT false, module_enabled boolean NOT NULL DEFAULT false,
  stove boolean NOT NULL DEFAULT false, trough boolean NOT NULL DEFAULT false,
  expires timestamptz NOT NULL, generation bigint NOT NULL DEFAULT 1,
  PRIMARY KEY (factory_id, connection_id),
  FOREIGN KEY (factory_id, connection_id, revision) REFERENCES replay.revisions
);
-- Serialize control changes with short schedule/claim/commit transactions.
-- Disable + re-enable and revision changes also fence outstanding tokens.
CREATE FUNCTION replay.fence() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(OLD.login::text, 0));
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Deactivate the binding to preserve its fencing history'; END IF;
  IF (OLD.login, OLD.factory_id, OLD.connection_id) IS DISTINCT FROM
     (NEW.login, NEW.factory_id, NEW.connection_id) OR NEW.revision < OLD.revision
    THEN RAISE EXCEPTION 'Invalid binding change'; END IF;
  NEW.generation := OLD.generation + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER fence BEFORE UPDATE OR DELETE ON replay.bindings FOR EACH ROW EXECUTE FUNCTION replay.fence();
CREATE TABLE replay.runs (
  factory_id uuid NOT NULL REFERENCES replay.factories, connection_id uuid NOT NULL,
  revision integer NOT NULL, slot timestamptz NOT NULL,
  CHECK (mod(extract(epoch from slot), 300) = 0),
  stage text NOT NULL CHECK(stage IN ('source','stove','trough')),
  state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','failed')),
  attempts smallint NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
  next_at timestamptz NOT NULL DEFAULT now(), token uuid, lease_until timestamptz,
  completed_at timestamptz,
  PRIMARY KEY (factory_id, connection_id, slot, stage),
  FOREIGN KEY (factory_id, connection_id, revision) REFERENCES replay.revisions,
  UNIQUE (factory_id, connection_id, revision, slot, stage),
  CHECK ((state = 'running') = (token IS NOT NULL AND lease_until IS NOT NULL))
);
CREATE INDEX runs_due ON replay.runs(factory_id, connection_id, next_at, slot)
  WHERE state IN ('pending','running');
CREATE TABLE replay.observations (
  factory_id uuid NOT NULL REFERENCES replay.factories, connection_id uuid NOT NULL,
  revision integer NOT NULL, slot timestamptz NOT NULL, stage text NOT NULL CHECK(stage IN ('stove','trough')),
  sensor text NOT NULL, source_at timestamptz NOT NULL, sample jsonb NOT NULL, result jsonb,
  PRIMARY KEY(factory_id, connection_id, stage, sensor, source_at),
  FOREIGN KEY(factory_id, connection_id, revision) REFERENCES replay.revisions,
  FOREIGN KEY(factory_id, connection_id, revision, slot, stage) REFERENCES replay.runs(factory_id, connection_id, revision, slot, stage)
);
CREATE INDEX samples_by_slot ON replay.observations(factory_id, connection_id, slot, stage);
ALTER TABLE replay.factories ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE replay.observations ENABLE ROW LEVEL SECURITY;
CREATE POLICY bound ON replay.bindings FOR SELECT TO blm_replay_runner
  USING (login = session_user AND active AND module_enabled AND expires > clock_timestamp() AND (stove OR trough));
CREATE POLICY approved ON replay.revisions FOR SELECT TO blm_replay_runner USING (EXISTS (
  SELECT FROM replay.bindings b WHERE (b.factory_id,b.connection_id,b.revision)
    = (revisions.factory_id,revisions.connection_id,revisions.revision)
));
CREATE FUNCTION replay.allowed(f uuid, c uuid, r integer, s text) RETURNS boolean
LANGUAGE sql SECURITY INVOKER SET search_path = pg_catalog AS $$
  SELECT EXISTS (SELECT FROM replay.bindings b WHERE (b.factory_id,b.connection_id,b.revision) = (f,c,r)
    AND CASE s WHEN 'source' THEN b.stove OR b.trough WHEN 'stove' THEN b.stove WHEN 'trough' THEN b.trough ELSE false END)
$$;
REVOKE ALL ON FUNCTION replay.allowed FROM PUBLIC;
GRANT EXECUTE ON FUNCTION replay.allowed TO blm_replay_runner;
CREATE POLICY scoped ON replay.runs FOR ALL TO blm_replay_runner
  USING (replay.allowed(factory_id,connection_id,revision,stage))
  WITH CHECK (replay.allowed(factory_id,connection_id,revision,stage));
CREATE POLICY scoped ON replay.observations FOR ALL TO blm_replay_runner
  USING (replay.allowed(factory_id,connection_id,revision,stage))
  WITH CHECK (replay.allowed(factory_id,connection_id,revision,stage));
GRANT SELECT ON replay.bindings, replay.revisions, replay.runs, replay.observations TO blm_replay_runner;
GRANT INSERT ON replay.runs, replay.observations TO blm_replay_runner;
GRANT UPDATE(state,attempts,next_at,token,lease_until,completed_at) ON replay.runs TO blm_replay_runner;
GRANT UPDATE(result) ON replay.observations TO blm_replay_runner;
