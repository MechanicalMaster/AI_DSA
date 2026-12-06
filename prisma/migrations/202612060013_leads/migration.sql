CREATE TABLE lead_import_previews (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, actor_id uuid NOT NULL REFERENCES users(id), token_hash text NOT NULL UNIQUE,
 file_hash text NOT NULL, rows_json jsonb NOT NULL, expires_at timestamptz NOT NULL DEFAULT now()+interval '30 minutes', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE leads (
 id uuid PRIMARY KEY, tenant_id uuid NOT NULL, lead_ref text NOT NULL, business_name text NOT NULL CHECK(length(trim(business_name))>0), business_normalized text NOT NULL,
 contact_name text, phone text, email text, city text, category text, status text NOT NULL DEFAULT 'IMPORTED', version integer NOT NULL DEFAULT 1,
 import_preview_id uuid NOT NULL REFERENCES lead_import_previews(id), source_row integer NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,lead_ref), UNIQUE(id,tenant_id)
);
CREATE UNIQUE INDEX unique_lead_business_phone ON leads(tenant_id,business_normalized,phone) WHERE phone IS NOT NULL;
CREATE TABLE lead_import_runs (
 id uuid PRIMARY KEY, preview_id uuid NOT NULL UNIQUE REFERENCES lead_import_previews(id), actor_id uuid NOT NULL REFERENCES users(id),
 result_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE lead_events (
 id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), actor_id uuid NOT NULL REFERENCES users(id),
 type text NOT NULL, payload jsonb NOT NULL, idempotency_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_lead_events BEFORE UPDATE OR DELETE ON lead_events FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TRIGGER immutable_import_runs BEFORE UPDATE OR DELETE ON lead_import_runs FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TRIGGER immutable_import_previews BEFORE UPDATE OR DELETE ON lead_import_previews FOR EACH ROW EXECUTE FUNCTION immutable_history();
