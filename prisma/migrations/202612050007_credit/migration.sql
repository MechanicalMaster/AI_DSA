ALTER TABLE applications ADD COLUMN material_version integer NOT NULL DEFAULT 1;
CREATE TABLE credit_assessments (
 analysis_id uuid PRIMARY KEY, application_id uuid NOT NULL,
 result_json jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(analysis_id,application_id) REFERENCES analyses(id,application_id)
);
CREATE TRIGGER immutable_credit_assessments BEFORE UPDATE OR DELETE ON credit_assessments FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE credit_findings (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 fingerprint text NOT NULL, analysis_id uuid NOT NULL, basis_hash text NOT NULL,
 status text NOT NULL CHECK(status IN ('OPEN','RESOLVED','UNKNOWN')), severity text NOT NULL DEFAULT 'HIGH',
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,fingerprint), UNIQUE(id,application_id),
 FOREIGN KEY(analysis_id,application_id) REFERENCES analyses(id,application_id)
);
CREATE TABLE credit_queries (
 id uuid PRIMARY KEY, finding_id uuid NOT NULL UNIQUE REFERENCES credit_findings(id),
 question text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE query_resolutions (
 id uuid PRIMARY KEY, query_id uuid NOT NULL REFERENCES credit_queries(id), application_id uuid NOT NULL REFERENCES applications(id),
 basis_hash text NOT NULL, reason text NOT NULL CHECK(length(trim(reason))>=10),
 evidence_id uuid NOT NULL, source_hash text NOT NULL, adjustment_fact_id uuid NOT NULL, adjustment_inr numeric(20,2) NOT NULL,
 residual_inr numeric(20,2) NOT NULL CHECK(residual_inr=0), actor_id uuid NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(query_id,basis_hash,evidence_id),
 FOREIGN KEY(evidence_id,application_id) REFERENCES evidence(id,application_id),
 FOREIGN KEY(adjustment_fact_id,application_id) REFERENCES facts(id,application_id)
);
CREATE TRIGGER immutable_resolutions BEFORE UPDATE OR DELETE ON query_resolutions FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE approvals (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), kind text NOT NULL CHECK(kind IN ('CREDIT','CAM')),
 snapshot_hash text NOT NULL, input_version integer NOT NULL, actor_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INVALIDATED')),
 created_at timestamptz NOT NULL DEFAULT now(), invalidated_at timestamptz
);
CREATE TABLE approval_invalidations (
 approval_id uuid PRIMARY KEY REFERENCES approvals(id), reason text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_invalidations BEFORE UPDATE OR DELETE ON approval_invalidations FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE FUNCTION guard_approval_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR ROW(NEW.id,NEW.application_id,NEW.kind,NEW.snapshot_hash,NEW.input_version,NEW.actor_id,NEW.created_at)
  IS DISTINCT FROM ROW(OLD.id,OLD.application_id,OLD.kind,OLD.snapshot_hash,OLD.input_version,OLD.actor_id,OLD.created_at)
  OR OLD.status<>'ACTIVE' OR NEW.status<>'INVALIDATED' OR NEW.invalidated_at IS NULL THEN
  RAISE EXCEPTION 'Approval history is immutable';
 END IF;
 INSERT INTO approval_invalidations(approval_id,reason) VALUES(OLD.id,'MATERIAL_INPUT_CHANGED') ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER approval_history BEFORE UPDATE OR DELETE ON approvals FOR EACH ROW EXECUTE FUNCTION guard_approval_history();
CREATE TABLE manual_tasks (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), kind text NOT NULL,
 status text NOT NULL DEFAULT 'OPEN', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,kind)
);
CREATE FUNCTION material_review_gate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed_count integer;
BEGIN
 IF NEW.version<>OLD.version AND (NEW.current_analysis_id IS NULL OR
   (NEW.state IN ('HOLD','REJECTED') AND NEW.state<>OLD.state)) THEN
  IF OLD.state='SUBMITTED' THEN
   NEW.state='SUBMITTED';
   NEW.current_analysis_id=OLD.current_analysis_id;
   NEW.material_version=OLD.material_version;
   INSERT INTO manual_tasks(id,application_id,kind) VALUES(gen_random_uuid(),OLD.id,'AMENDMENT_AFTER_SUBMISSION') ON CONFLICT DO NOTHING;
  ELSE
   NEW.material_version=OLD.material_version+1;
   UPDATE approvals SET status='INVALIDATED',invalidated_at=now() WHERE application_id=OLD.id AND status='ACTIVE';
   GET DIAGNOSTICS changed_count=ROW_COUNT;
   IF (OLD.state IN ('CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED') OR changed_count>0)
     AND NEW.state NOT IN ('HOLD','REJECTED') THEN NEW.state='CREDIT_REVIEW'; END IF;
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER material_review_gate BEFORE UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION material_review_gate();
CREATE TABLE document_reviews (
 id uuid PRIMARY KEY, document_id uuid NOT NULL REFERENCES documents(id), source_hash text NOT NULL,
 actor_id uuid NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(document_id,source_hash)
);
CREATE TRIGGER immutable_document_reviews BEFORE UPDATE OR DELETE ON document_reviews FOR EACH ROW EXECUTE FUNCTION immutable_history();
