CREATE TABLE bureau_subjects (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 synthetic_key text NOT NULL CHECK(synthetic_key ~ '^SYN-[A-Z]+-[0-9]{2}$'),
 subject_type text NOT NULL CHECK(subject_type IN ('CONSUMER','COMMERCIAL')),
 profile_key text NOT NULL,
 roles text[] NOT NULL CHECK(cardinality(roles)>0 AND roles <@ ARRAY['BUSINESS','PROPRIETOR','PARTNER','GUARANTOR','CO_APPLICANT','PROMOTER']),
 UNIQUE(application_id,synthetic_key), UNIQUE(id,application_id,subject_type)
);
CREATE TABLE bureau_consents (
 id uuid PRIMARY KEY, application_id uuid NOT NULL, subject_id uuid NOT NULL, report_type text NOT NULL,
 session_id uuid NOT NULL, verification text NOT NULL CHECK(verification IN ('APPLICANT_SESSION','SEPARATE_DEMO_CREDENTIAL')),
 purpose text NOT NULL DEFAULT 'APPLICATION_CREDIT_REVIEW' CHECK(purpose='APPLICATION_CREDIT_REVIEW'),
 provider_mode text NOT NULL DEFAULT 'MOCK' CHECK(provider_mode='MOCK'),
 granted boolean NOT NULL, expires_at timestamptz NOT NULL,
 occurred_at timestamptz NOT NULL DEFAULT now(), sequence bigint GENERATED ALWAYS AS IDENTITY,
 FOREIGN KEY(subject_id,application_id,report_type) REFERENCES bureau_subjects(id,application_id,subject_type),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id),
 UNIQUE(id,subject_id,application_id,report_type)
);
CREATE INDEX bureau_consent_latest ON bureau_consents(subject_id, sequence DESC);
CREATE TRIGGER immutable_bureau_consent BEFORE UPDATE OR DELETE ON bureau_consents FOR EACH ROW EXECUTE FUNCTION immutable_history();

CREATE TABLE bureau_requests (
 id uuid PRIMARY KEY, application_id uuid NOT NULL, subject_id uuid NOT NULL, report_type text NOT NULL, consent_id uuid NOT NULL,
 scenario text NOT NULL CHECK(scenario IN ('STANDARD','NO_HIT','THIN_FILE','TIMEOUT','SUBJECT_MISMATCH','PARTIAL','STALE','CONSUMER_SCORE_650','COMMERCIAL_RANK_7')),
 state text NOT NULL DEFAULT 'QUEUED' CHECK(state IN ('QUEUED','RUNNING','SUCCEEDED','NO_HIT','FAILED','TIMED_OUT','CANCELLED')),
 attempt integer NOT NULL DEFAULT 0 CHECK(attempt BETWEEN 0 AND 3),
 requested_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(consent_id,subject_id,application_id,report_type) REFERENCES bureau_consents(id,subject_id,application_id,report_type),
 UNIQUE(subject_id,consent_id,scenario), UNIQUE(id,application_id)
);
CREATE INDEX bureau_request_latest ON bureau_requests(application_id, requested_at DESC);
CREATE TABLE bureau_reports (
 id uuid PRIMARY KEY, application_id uuid NOT NULL, request_id uuid NOT NULL, provider_report_id text NOT NULL,
 content_hash text NOT NULL, payload jsonb NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(request_id,application_id) REFERENCES bureau_requests(id,application_id),
 UNIQUE(request_id), UNIQUE(id,application_id)
);
CREATE TRIGGER immutable_bureau_report BEFORE UPDATE OR DELETE ON bureau_reports FOR EACH ROW EXECUTE FUNCTION immutable_history();
ALTER TABLE bureau_requests ADD COLUMN issue text;
