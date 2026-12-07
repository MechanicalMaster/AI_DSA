CREATE TABLE bank_statement_extractions (
 document_id uuid PRIMARY KEY,
 application_id uuid NOT NULL,
 model_run_id uuid NOT NULL REFERENCES model_runs(id),
 source_hash text NOT NULL,
 payload jsonb NOT NULL CHECK(payload->>'schemaVersion'='1' AND payload->>'method'='bank-monthly-v1'),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(document_id,application_id),
 FOREIGN KEY(document_id,application_id) REFERENCES documents(id,application_id)
);
CREATE FUNCTION bank_extraction_source_gate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM documents d JOIN model_runs m ON m.document_id=d.id AND m.case_id=d.application_id
   WHERE d.id=NEW.document_id AND d.application_id=NEW.application_id AND d.sha256=NEW.source_hash
   AND m.id=NEW.model_run_id AND m.input_hash=NEW.source_hash) THEN
   RAISE EXCEPTION 'Bank extraction source mismatch';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER bank_extraction_source_gate BEFORE INSERT ON bank_statement_extractions FOR EACH ROW EXECUTE FUNCTION bank_extraction_source_gate();
CREATE TRIGGER immutable_bank_extractions BEFORE UPDATE OR DELETE ON bank_statement_extractions FOR EACH ROW EXECUTE FUNCTION immutable_history();
