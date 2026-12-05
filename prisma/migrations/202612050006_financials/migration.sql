CREATE TABLE financial_assumptions (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), revision integer NOT NULL,
 actor_id uuid NOT NULL REFERENCES users(id), values_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,revision)
);
CREATE TRIGGER immutable_assumptions BEFORE UPDATE OR DELETE ON financial_assumptions FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE analyses (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 input_hash text NOT NULL, inputs_json jsonb NOT NULL, metrics_json jsonb NOT NULL, forecast_json jsonb NOT NULL,
 calc_version text NOT NULL, model_run_id uuid REFERENCES model_runs(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,input_hash,calc_version), UNIQUE(id,application_id)
);
CREATE TRIGGER immutable_analyses BEFORE UPDATE OR DELETE ON analyses FOR EACH ROW EXECUTE FUNCTION immutable_history();
ALTER TABLE applications ADD COLUMN current_analysis_id uuid;
ALTER TABLE applications ADD CONSTRAINT current_analysis_case_fk FOREIGN KEY(current_analysis_id,id) REFERENCES analyses(id,application_id);
