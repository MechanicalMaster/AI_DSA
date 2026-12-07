ALTER TABLE applications ADD COLUMN business_name text, ADD COLUMN borrower_profile_ready boolean NOT NULL DEFAULT false;
ALTER TABLE documents ADD COLUMN declared_type text CHECK(declared_type IN ('FINANCIALS','BANK','GST'));
CREATE TABLE borrower_profile_revisions (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), session_id uuid NOT NULL,
 revision integer NOT NULL CHECK(revision>0), request_id uuid NOT NULL, payload jsonb NOT NULL, completed boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,revision), UNIQUE(application_id,request_id),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id)
);
CREATE TRIGGER immutable_borrower_profile BEFORE UPDATE OR DELETE ON borrower_profile_revisions FOR EACH ROW EXECUTE FUNCTION immutable_history();
