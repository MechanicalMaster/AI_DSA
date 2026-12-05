CREATE TABLE submissions (
 id uuid PRIMARY KEY, application_id uuid NOT NULL UNIQUE REFERENCES applications(id), cam_id uuid NOT NULL,
 recipient text NOT NULL, consent_id uuid NOT NULL REFERENCES consents(id), actor_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','SENDING','ACCEPTED','REPLAY_ACCEPTED','UNKNOWN_DELIVERY','FAILED','CANCELLED')),
 provider_message_id text UNIQUE, idempotency_key text NOT NULL UNIQUE, sha256 text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('live','replay')), sent_at timestamptz, dispatch_at timestamptz,
 issue text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(cam_id,application_id) REFERENCES cams(id,application_id)
);
CREATE FUNCTION guard_submission_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' OR ROW(NEW.id,NEW.application_id,NEW.cam_id,NEW.recipient,NEW.consent_id,NEW.actor_id,NEW.idempotency_key,NEW.sha256,NEW.mode,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.application_id,OLD.cam_id,OLD.recipient,OLD.consent_id,OLD.actor_id,OLD.idempotency_key,OLD.sha256,OLD.mode,OLD.created_at)
 OR (OLD.provider_message_id IS NOT NULL AND NEW.provider_message_id IS DISTINCT FROM OLD.provider_message_id)
 OR (OLD.sent_at IS NOT NULL AND NEW.sent_at IS DISTINCT FROM OLD.sent_at)
 THEN RAISE EXCEPTION 'Submission identity is immutable'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER submission_history BEFORE UPDATE OR DELETE ON submissions FOR EACH ROW EXECUTE FUNCTION guard_submission_history();
CREATE TABLE email_events (
 id text PRIMARY KEY, provider_message_id text NOT NULL, type text NOT NULL,
 occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(), payload_hash text NOT NULL,
 mode text NOT NULL CHECK(mode IN ('live','replay'))
);
CREATE TRIGGER immutable_email_events BEFORE UPDATE OR DELETE ON email_events FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE mailbox_receipts (
 id uuid PRIMARY KEY, submission_id uuid NOT NULL UNIQUE REFERENCES submissions(id), sha256 text NOT NULL,
 note text NOT NULL CHECK(length(trim(note))>=10), actor_id uuid NOT NULL REFERENCES users(id), verified_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER immutable_receipts BEFORE UPDATE OR DELETE ON mailbox_receipts FOR EACH ROW EXECUTE FUNCTION immutable_history();
-- Serialize material writes with the dispatch boundary without holding a DB transaction over HTTP.
CREATE FUNCTION guard_dispatch_inputs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.version<>OLD.version AND NEW.state<>'SUBMITTED' AND EXISTS(SELECT 1 FROM submissions WHERE application_id=OLD.id AND status='SENDING')
 THEN RAISE EXCEPTION 'Email acceptance pending; retry changes after delivery reconciliation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER dispatch_input_guard BEFORE UPDATE ON applications FOR EACH ROW EXECUTE FUNCTION guard_dispatch_inputs();
