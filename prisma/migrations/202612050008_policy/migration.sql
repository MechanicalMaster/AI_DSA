CREATE TABLE policies (
 id uuid PRIMARY KEY, lender_name text NOT NULL, product text NOT NULL, version integer NOT NULL,
 published_at timestamptz NOT NULL DEFAULT now(), rules_json jsonb NOT NULL, terms_json jsonb NOT NULL,
 currency text NOT NULL CHECK(currency='INR'), content_hash text NOT NULL, UNIQUE(lender_name,product,version)
);
CREATE TRIGGER immutable_policies BEFORE UPDATE OR DELETE ON policies FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE evaluations (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), analysis_id uuid NOT NULL,
 policy_id uuid NOT NULL REFERENCES policies(id), results_json jsonb NOT NULL, inputs_json jsonb NOT NULL,
 decision text NOT NULL CHECK(decision IN ('PASS','FAIL','UNKNOWN')), created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(analysis_id,application_id) REFERENCES analyses(id,application_id), UNIQUE(analysis_id,policy_id)
);
CREATE TRIGGER immutable_evaluations BEFORE UPDATE OR DELETE ON evaluations FOR EACH ROW EXECUTE FUNCTION immutable_history();
