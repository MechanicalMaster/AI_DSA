CREATE TYPE "ApplicationState" AS ENUM ('DRAFT','ONBOARDING','COLLECTING','ASSESSING','CREDIT_REVIEW','CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED','SUBMITTED','HOLD','REJECTED');
CREATE TABLE borrowers (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, display_name text NOT NULL,
 constitution text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,tenant_id)
);
CREATE TABLE applications (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, borrower_id uuid NOT NULL, analyst_id uuid REFERENCES users(id),
 state "ApplicationState" NOT NULL DEFAULT 'DRAFT', version integer NOT NULL DEFAULT 1,
 requested_amount numeric(20,2), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(borrower_id,tenant_id) REFERENCES borrowers(id,tenant_id), UNIQUE(id,tenant_id)
);
CREATE TABLE evidence (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 source_kind text NOT NULL CHECK(source_kind IN ('DOCUMENT','INTERACTION')),
 source_id uuid NOT NULL, source_hash text NOT NULL, locator jsonb NOT NULL, quote text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,application_id)
);
CREATE TABLE facts (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 key text NOT NULL, entity_key text NOT NULL, period text NOT NULL, value_json jsonb,
 unit text NOT NULL, origin text NOT NULL CHECK(origin IN ('DECLARED','EXTRACTED','REVIEWED')),
 status text NOT NULL CHECK(status IN ('UNKNOWN','REVIEW_REQUIRED','REVIEWED','CONFLICTED','SUPERSEDED')),
 evidence_id uuid, supersedes_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(evidence_id,application_id) REFERENCES evidence(id,application_id),
 UNIQUE(id,application_id), FOREIGN KEY(supersedes_id,application_id) REFERENCES facts(id,application_id)
);
CREATE TABLE fact_selections (
 application_id uuid NOT NULL REFERENCES applications(id), key text NOT NULL, entity_key text NOT NULL,
 period text NOT NULL, fact_id uuid NOT NULL, selected_by uuid NOT NULL REFERENCES users(id),
 PRIMARY KEY(application_id,key,entity_key,period),
 FOREIGN KEY(fact_id,application_id) REFERENCES facts(id,application_id)
);
CREATE TABLE workflow_events (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), actor_id uuid NOT NULL REFERENCES users(id),
 type text NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), correlation_id uuid NOT NULL, causation_id uuid,
 payload jsonb NOT NULL, idempotency_key text NOT NULL UNIQUE
);
CREATE TABLE jobs (
 id uuid PRIMARY KEY, event_id uuid NOT NULL UNIQUE REFERENCES workflow_events(id),
 type text NOT NULL, payload jsonb NOT NULL, status text NOT NULL DEFAULT 'PENDING'
 CHECK(status IN ('PENDING','RUNNING','SUCCEEDED','FAILED','MANUAL_REVIEW')),
 attempt integer NOT NULL DEFAULT 0, run_after timestamptz NOT NULL DEFAULT now(),
 lease_until timestamptz, last_error text, idempotency_key text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION immutable_history() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 RAISE EXCEPTION 'Immutable history'; END $$;
CREATE TRIGGER immutable_facts BEFORE UPDATE OR DELETE ON facts FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TRIGGER immutable_events BEFORE UPDATE OR DELETE ON workflow_events FOR EACH ROW EXECUTE FUNCTION immutable_history();
