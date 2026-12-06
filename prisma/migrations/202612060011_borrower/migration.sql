CREATE TABLE invitations (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), email text NOT NULL,
 token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, revoked_at timestamptz,
 consent_note text NOT NULL CHECK(length(trim(consent_note))>=10), created_by uuid NOT NULL REFERENCES users(id),
 request_key uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,request_key), UNIQUE(id,application_id)
);
CREATE UNIQUE INDEX one_current_invitation ON invitations(application_id) WHERE revoked_at IS NULL;
CREATE TABLE otp_challenges (
 id uuid PRIMARY KEY, invitation_id uuid NOT NULL REFERENCES invitations(id), code_hash text NOT NULL,
 expires_at timestamptz NOT NULL, attempts integer NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 5),
 consumed_at timestamptz, request_key uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(invitation_id,request_key)
);
CREATE TABLE borrower_sessions (
 id uuid PRIMARY KEY, invitation_id uuid NOT NULL, application_id uuid NOT NULL REFERENCES applications(id), verified_email text NOT NULL,
 session_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), FOREIGN KEY(invitation_id,application_id) REFERENCES invitations(id,application_id)
);
CREATE TABLE borrower_consents (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), invitation_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose='ONBOARD'), value boolean NOT NULL CHECK(value), channel text NOT NULL DEFAULT 'EMAIL_OTP',
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(invitation_id), FOREIGN KEY(invitation_id,application_id) REFERENCES invitations(id,application_id)
);
CREATE TRIGGER immutable_borrower_consents BEFORE UPDATE OR DELETE ON borrower_consents FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE auth_rate_limits (
 key_hash text NOT NULL, window_start timestamptz NOT NULL, attempts integer NOT NULL,
 PRIMARY KEY(key_hash,window_start)
);
CREATE TABLE auth_mail (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), invitation_id uuid NOT NULL,
 challenge_id uuid REFERENCES otp_challenges(id), kind text NOT NULL CHECK(kind IN ('INVITATION','OTP')),
 recipient text NOT NULL, encrypted_body text NOT NULL, mode text NOT NULL CHECK(mode IN ('live','replay')),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENDING','ACCEPTED','REPLAY_ACCEPTED','FAILED','CANCELLED','UNKNOWN_DELIVERY')),
 provider_message_id text UNIQUE, sent_at timestamptz, issue text, expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(invitation_id,application_id) REFERENCES invitations(id,application_id),
 CHECK((kind='OTP')=(challenge_id IS NOT NULL))
);
CREATE FUNCTION guard_auth_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='invitations' AND ROW(NEW.id,NEW.application_id,NEW.email,NEW.token_hash,NEW.consent_note,NEW.created_by,NEW.request_key,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.application_id,OLD.email,OLD.token_hash,OLD.consent_note,OLD.created_by,OLD.request_key,OLD.created_at)
 THEN RAISE EXCEPTION 'Invitation identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER invitation_identity BEFORE UPDATE ON invitations FOR EACH ROW EXECUTE FUNCTION guard_auth_identity();
-- Borrower/system audit events have no staff actor; actor type is explicit in their payload.
ALTER TABLE workflow_events ALTER COLUMN actor_id DROP NOT NULL;
CREATE INDEX borrower_sessions_active ON borrower_sessions(session_hash) WHERE revoked_at IS NULL;
