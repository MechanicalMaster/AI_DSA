CREATE TABLE consents (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), purpose text NOT NULL CHECK(purpose='SHARE'),
 value boolean NOT NULL, channel text NOT NULL, note text NOT NULL CHECK(length(trim(note))>=10), actor_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,application_id)
);
CREATE TRIGGER immutable_consents BEFORE UPDATE OR DELETE ON consents FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE cams (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), analysis_id uuid NOT NULL,
 evaluation_id uuid NOT NULL REFERENCES evaluations(id), credit_approval_id uuid NOT NULL REFERENCES approvals(id),
 revision integer NOT NULL, sections_json jsonb NOT NULL, context_json jsonb NOT NULL, binding_hash text NOT NULL,
 object_key text NOT NULL, sha256 text NOT NULL, mode text NOT NULL CHECK(mode IN ('live','replay')),
 model_run_id uuid REFERENCES model_runs(id), actor_id uuid NOT NULL REFERENCES users(id), source_cam_id uuid REFERENCES cams(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,revision), UNIQUE(id,application_id),
 FOREIGN KEY(analysis_id,application_id) REFERENCES analyses(id,application_id)
);
CREATE TRIGGER immutable_cams BEFORE UPDATE OR DELETE ON cams FOR EACH ROW EXECUTE FUNCTION immutable_history();
ALTER TABLE applications ADD COLUMN current_cam_id uuid;
ALTER TABLE applications ADD CONSTRAINT current_cam_case_fk FOREIGN KEY(current_cam_id,id) REFERENCES cams(id,application_id);
CREATE TABLE cam_signoffs (
 approval_id uuid PRIMARY KEY REFERENCES approvals(id), cam_id uuid NOT NULL REFERENCES cams(id), consent_id uuid NOT NULL REFERENCES consents(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_cam_signoffs BEFORE UPDATE OR DELETE ON cam_signoffs FOR EACH ROW EXECUTE FUNCTION immutable_history();
ALTER TABLE model_runs ALTER COLUMN document_id DROP NOT NULL;
ALTER TABLE model_runs ADD CONSTRAINT model_run_document_purpose CHECK(purpose<>'EXTRACTION' OR document_id IS NOT NULL);
