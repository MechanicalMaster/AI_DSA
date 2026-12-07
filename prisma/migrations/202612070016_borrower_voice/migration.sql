CREATE TABLE borrower_voice_attempts (
 id uuid PRIMARY KEY,
 application_id uuid NOT NULL REFERENCES applications(id),
 session_id uuid NOT NULL,
 field text NOT NULL CHECK(field IN ('constitution','vintage_years','category','funding_purpose','requested_amount','cc_limit','cc_outstanding','gstin')),
 language text NOT NULL CHECK(language IN ('en','hi')),
 expected_version integer NOT NULL CHECK(expected_version>0),
 model text NOT NULL,
 consent_version text NOT NULL CHECK(consent_version='borrower-audio-v1'),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id)
);
CREATE INDEX borrower_voice_rate ON borrower_voice_attempts(application_id,created_at);
CREATE TRIGGER immutable_borrower_voice_attempt BEFORE UPDATE OR DELETE ON borrower_voice_attempts FOR EACH ROW EXECUTE FUNCTION immutable_history();
