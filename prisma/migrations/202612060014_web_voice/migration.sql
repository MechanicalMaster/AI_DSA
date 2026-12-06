ALTER TABLE leads ADD COLUMN suppressed_at timestamptz;
ALTER TABLE applications ADD COLUMN lead_id uuid UNIQUE REFERENCES leads(id);
CREATE TABLE voice_calls (
 id uuid PRIMARY KEY, lead_id uuid NOT NULL REFERENCES leads(id), actor_id uuid NOT NULL REFERENCES users(id),
 request_key uuid NOT NULL, mode text NOT NULL CHECK(mode IN ('replay','live')), transport text NOT NULL DEFAULT 'WEBRTC' CHECK(transport='WEBRTC'),
 status text NOT NULL DEFAULT 'PENDING' CHECK(status IN ('PENDING','CONNECTING','ACTIVE','COMPLETED','ERROR','UNKNOWN_DELIVERY','CANCELLED')),
 language text NOT NULL CHECK(language IN ('en','hi')), stage text NOT NULL DEFAULT 'PERMISSION', version integer NOT NULL DEFAULT 1,
 contact_note text NOT NULL, processing_consent boolean NOT NULL CHECK(processing_consent), record_consent boolean NOT NULL DEFAULT false,
 provider_id text UNIQUE, provider_model text, controller_token uuid, lease_until timestamptz, expires_at timestamptz NOT NULL DEFAULT now()+interval '5 minutes',
 candidate_email text, confirmed_email text, invite_consent boolean NOT NULL DEFAULT false, callback_at timestamptz,
 disposition text, intent text NOT NULL DEFAULT 'UNKNOWN', summary text, duration_seconds integer, issue text,
 application_id uuid REFERENCES applications(id), created_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
 UNIQUE(lead_id,request_key), CHECK(duration_seconds IS NULL OR duration_seconds>=0)
);
CREATE UNIQUE INDEX one_active_voice_call ON voice_calls(lead_id) WHERE status IN ('PENDING','CONNECTING','ACTIVE','UNKNOWN_DELIVERY');
CREATE TABLE voice_events (
 id uuid PRIMARY KEY,call_id uuid NOT NULL REFERENCES voice_calls(id),provider_event_id text NOT NULL,
 kind text NOT NULL, transcript text, payload jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(call_id,provider_event_id)
);
CREATE TRIGGER immutable_voice_events BEFORE UPDATE OR DELETE ON voice_events FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE FUNCTION voice_transcript_consent() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
 IF NEW.transcript IS NOT NULL AND NOT EXISTS(SELECT 1 FROM voice_calls WHERE id=NEW.call_id AND record_consent) THEN RAISE EXCEPTION 'Transcript retention not permitted'; END IF;
 RETURN NEW; END $$;
CREATE TRIGGER voice_transcript_permission BEFORE INSERT ON voice_events FOR EACH ROW EXECUTE FUNCTION voice_transcript_consent();
