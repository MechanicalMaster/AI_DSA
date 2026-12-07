CREATE TABLE merchant_meetings (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), analyst_id uuid NOT NULL REFERENCES users(id),
 title text NOT NULL, purpose text NOT NULL, location text NOT NULL DEFAULT '', timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK(timezone='Asia/Kolkata'),
 scheduled_start timestamptz NOT NULL, scheduled_end timestamptz NOT NULL, merchant_confirmed boolean NOT NULL DEFAULT false,
 status text NOT NULL DEFAULT 'SCHEDULED' CHECK(status IN ('SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')),
 version integer NOT NULL DEFAULT 1 CHECK(version>0), started_at timestamptz, ended_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,application_id), CHECK(scheduled_end>scheduled_start AND scheduled_end<=scheduled_start+interval '8 hours')
);
CREATE INDEX merchant_meeting_schedule ON merchant_meetings(application_id,scheduled_start);
CREATE TABLE meeting_captures (
 id uuid PRIMARY KEY, meeting_id uuid NOT NULL, application_id uuid NOT NULL, analyst_id uuid NOT NULL REFERENCES users(id),
 status text NOT NULL CHECK(status IN ('CONNECTING','ACTIVE','STOPPED','ERROR')), mode text NOT NULL CHECK(mode IN ('live','replay')),
 language text NOT NULL CHECK(language IN ('en','hi')), consent_version text NOT NULL CHECK(consent_version='merchant-meeting-v1'), consent_note text NOT NULL,
 processing_consent boolean NOT NULL CHECK(processing_consent), retention_consent boolean NOT NULL,
 provider_id text UNIQUE, provider_model text, controller_token uuid, lease_until timestamptz, controller_ready boolean NOT NULL DEFAULT false,
 client_until timestamptz NOT NULL, auth_expires_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
 started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz, issue text,
 UNIQUE(id,meeting_id,application_id), FOREIGN KEY(meeting_id,application_id) REFERENCES merchant_meetings(id,application_id)
);
CREATE UNIQUE INDEX one_analyst_meeting_capture ON meeting_captures(analyst_id) WHERE status IN ('CONNECTING','ACTIVE');
CREATE INDEX meeting_capture_poll ON meeting_captures(status,expires_at);
CREATE TABLE meeting_entries (
 id uuid PRIMARY KEY, meeting_id uuid NOT NULL, application_id uuid NOT NULL,
 author_id uuid REFERENCES users(id), kind text NOT NULL CHECK(kind IN ('NOTE','TRANSCRIPT','QUESTION')),
 body text NOT NULL CHECK(length(body)>0 AND length(body)<=8000), capture_id uuid, provider_item_id text, offset_ms integer CHECK(offset_ms>=0 AND offset_ms<=3600000),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(id,meeting_id,application_id), UNIQUE(capture_id,provider_item_id),
 FOREIGN KEY(meeting_id,application_id) REFERENCES merchant_meetings(id,application_id),
 FOREIGN KEY(capture_id,meeting_id,application_id) REFERENCES meeting_captures(id,meeting_id,application_id),
 CHECK((kind='TRANSCRIPT' AND capture_id IS NOT NULL AND provider_item_id IS NOT NULL AND author_id IS NULL) OR (kind<>'TRANSCRIPT' AND capture_id IS NULL AND provider_item_id IS NULL AND author_id IS NOT NULL))
);
CREATE TRIGGER immutable_meeting_entries BEFORE UPDATE OR DELETE ON meeting_entries FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE FUNCTION guard_meeting_transcript() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.kind='TRANSCRIPT' AND NOT EXISTS(
  SELECT 1 FROM meeting_captures c JOIN merchant_meetings m ON m.id=c.meeting_id JOIN applications a ON a.id=c.application_id JOIN users u ON u.id=c.analyst_id
  WHERE c.id=NEW.capture_id AND c.meeting_id=NEW.meeting_id AND c.application_id=NEW.application_id
  AND c.status='ACTIVE' AND c.processing_consent AND c.retention_consent AND c.expires_at>now() AND c.auth_expires_at>now() AND c.client_until>now()
  AND m.status='IN_PROGRESS' AND a.analyst_id=c.analyst_id AND u.active AND u.role='ANALYST') THEN RAISE EXCEPTION 'Active consented meeting capture required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER meeting_transcript_consent BEFORE INSERT ON meeting_entries FOR EACH ROW EXECUTE FUNCTION guard_meeting_transcript();
CREATE TABLE meeting_followups (
 id uuid PRIMARY KEY, meeting_id uuid NOT NULL, application_id uuid NOT NULL, created_by uuid NOT NULL REFERENCES users(id),
 title text NOT NULL, due_at timestamptz NOT NULL, status text NOT NULL DEFAULT 'OPEN' CHECK(status IN ('OPEN','DONE')),
 version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(meeting_id,application_id) REFERENCES merchant_meetings(id,application_id)
);
