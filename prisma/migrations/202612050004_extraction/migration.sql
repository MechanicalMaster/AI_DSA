ALTER TABLE documents ADD COLUMN extraction_status text NOT NULL DEFAULT 'PENDING' CHECK(extraction_status IN ('PENDING','PARSED','MANUAL_REVIEW'));
CREATE TABLE document_pages (
 document_id uuid NOT NULL REFERENCES documents(id), page integer NOT NULL CHECK(page BETWEEN 1 AND 100),
 text text NOT NULL, source_hash text NOT NULL, PRIMARY KEY(document_id,page)
);
CREATE TRIGGER immutable_pages BEFORE UPDATE OR DELETE ON document_pages FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE model_runs (
 id uuid PRIMARY KEY, case_id uuid NOT NULL REFERENCES applications(id), document_id uuid NOT NULL REFERENCES documents(id),
 purpose text NOT NULL DEFAULT 'EXTRACTION', model text NOT NULL, mode text NOT NULL CHECK(mode IN ('replay','live')),
 prompt_version text NOT NULL, schema_version integer NOT NULL, input_hash text NOT NULL,
 status text NOT NULL CHECK(status IN ('RUNNING','SUCCEEDED','INVALID','ERROR','STALE')), duration_ms integer,
 provider_id text, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE facts ADD COLUMN model_run_id uuid REFERENCES model_runs(id);
