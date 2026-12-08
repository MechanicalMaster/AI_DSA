-- Additive foundation only. No consent is inferred and no user is promoted.
ALTER TYPE "StaffRole" ADD VALUE IF NOT EXISTS 'FIELD_EXECUTIVE';

CREATE TABLE release_consent_events (
 id uuid PRIMARY KEY,
 application_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 purpose text NOT NULL CHECK(purpose IN ('RECORD','RETAIN_AUDIO','PHOTO','LOCATION','REMINDER')),
 scope text NOT NULL CHECK(scope IN ('DIY','MEETING','REMINDER')),
 meeting_id uuid,
 granted boolean NOT NULL,
 actor_id uuid REFERENCES users(id),
 borrower_session_id uuid,
 policy_version text NOT NULL CHECK(length(trim(policy_version)) BETWEEN 1 AND 100),
 note text NOT NULL CHECK(length(trim(note)) BETWEEN 10 AND 2000),
 request_id uuid NOT NULL,
 sequence bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,request_id),
 FOREIGN KEY(application_id,tenant_id) REFERENCES applications(id,tenant_id),
 FOREIGN KEY(meeting_id,application_id) REFERENCES merchant_meetings(id,application_id),
 FOREIGN KEY(borrower_session_id,application_id) REFERENCES borrower_sessions(id,application_id),
 CHECK((actor_id IS NULL)<>(borrower_session_id IS NULL)),
 CHECK((scope='MEETING')=(meeting_id IS NOT NULL)),
 CHECK((scope='REMINDER')=(purpose='REMINDER')),
 CHECK(purpose NOT IN ('PHOTO','LOCATION') OR scope='MEETING')
);
CREATE INDEX release_consent_latest ON release_consent_events(application_id,scope,purpose,sequence DESC);
CREATE TRIGGER immutable_release_consent BEFORE UPDATE OR DELETE ON release_consent_events
 FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE FUNCTION guard_release_consent_actor() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 -- T01 has no field assignment/consent endpoint yet. Field access stays denied.
 IF NEW.actor_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM users u JOIN applications a ON a.id=NEW.application_id
  WHERE u.id=NEW.actor_id AND u.active AND u.tenant_id=NEW.tenant_id
   AND (u.role='ADMIN' OR (u.role='ANALYST' AND a.analyst_id=u.id))
 ) THEN RAISE EXCEPTION 'Authorized consent actor required'; END IF;
 IF NEW.borrower_session_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM borrower_sessions s JOIN invitations i ON i.id=s.invitation_id AND i.application_id=s.application_id
  WHERE s.id=NEW.borrower_session_id AND s.application_id=NEW.application_id
   AND s.verified_email=i.email AND s.revoked_at IS NULL AND s.expires_at>now()
   AND s.last_seen_at>now()-interval '30 minutes' AND i.revoked_at IS NULL AND i.expires_at>now()
 ) THEN RAISE EXCEPTION 'Verified consent session required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER release_consent_actor BEFORE INSERT ON release_consent_events
 FOR EACH ROW EXECUTE FUNCTION guard_release_consent_actor();

-- A source mapping supplements, never changes, the original evidence/hash/quote.
ALTER TABLE meeting_entries ADD CONSTRAINT meeting_entry_case_unique UNIQUE(id,application_id);
CREATE TABLE interaction_evidence_sources (
 evidence_id uuid PRIMARY KEY,
 application_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('DIY_TURN','MANUAL_NOTE','VISIT_SEGMENT')),
 borrower_message_id uuid,
 meeting_entry_id uuid,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(evidence_id,application_id) REFERENCES evidence(id,application_id),
 FOREIGN KEY(borrower_message_id,application_id) REFERENCES borrower_messages(id,application_id),
 FOREIGN KEY(meeting_entry_id,application_id) REFERENCES meeting_entries(id,application_id),
 CHECK((borrower_message_id IS NULL)<>(meeting_entry_id IS NULL)),
 UNIQUE(evidence_id,application_id),
 CHECK((kind='DIY_TURN')=(borrower_message_id IS NOT NULL))
);
CREATE FUNCTION guard_interaction_evidence_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM evidence e WHERE e.id=NEW.evidence_id AND e.application_id=NEW.application_id
  AND e.source_kind='INTERACTION' AND e.source_id=coalesce(NEW.borrower_message_id,NEW.meeting_entry_id))
 THEN RAISE EXCEPTION 'Evidence source identity mismatch'; END IF;
 IF NEW.meeting_entry_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM meeting_entries m
  WHERE m.id=NEW.meeting_entry_id AND m.application_id=NEW.application_id
   AND ((NEW.kind='MANUAL_NOTE' AND m.kind='NOTE') OR (NEW.kind='VISIT_SEGMENT' AND m.kind='TRANSCRIPT')))
 THEN RAISE EXCEPTION 'Evidence source kind mismatch'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER interaction_evidence_source_guard BEFORE INSERT ON interaction_evidence_sources
 FOR EACH ROW EXECUTE FUNCTION guard_interaction_evidence_source();
CREATE TRIGGER immutable_interaction_evidence_source BEFORE UPDATE OR DELETE ON interaction_evidence_sources
 FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE FUNCTION map_interaction_evidence_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.source_kind='INTERACTION' THEN
  IF EXISTS(SELECT 1 FROM borrower_messages WHERE id=NEW.source_id AND application_id=NEW.application_id) THEN
   INSERT INTO interaction_evidence_sources(evidence_id,application_id,kind,borrower_message_id)
    VALUES(NEW.id,NEW.application_id,'DIY_TURN',NEW.source_id);
  ELSE
   INSERT INTO interaction_evidence_sources(evidence_id,application_id,kind,meeting_entry_id)
    SELECT NEW.id,NEW.application_id,CASE WHEN kind='NOTE' THEN 'MANUAL_NOTE' ELSE 'VISIT_SEGMENT' END,id
    FROM meeting_entries WHERE id=NEW.source_id AND application_id=NEW.application_id AND kind IN ('NOTE','TRANSCRIPT');
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER map_interaction_evidence AFTER INSERT ON evidence
 FOR EACH ROW EXECUTE FUNCTION map_interaction_evidence_source();
INSERT INTO interaction_evidence_sources(evidence_id,application_id,kind,borrower_message_id)
 SELECT e.id,e.application_id,'DIY_TURN',m.id FROM evidence e
 JOIN borrower_messages m ON m.id=e.source_id AND m.application_id=e.application_id
 WHERE e.source_kind='INTERACTION' ON CONFLICT DO NOTHING;
INSERT INTO interaction_evidence_sources(evidence_id,application_id,kind,meeting_entry_id)
 SELECT e.id,e.application_id,CASE WHEN m.kind='NOTE' THEN 'MANUAL_NOTE' ELSE 'VISIT_SEGMENT' END,m.id
 FROM evidence e JOIN meeting_entries m ON m.id=e.source_id AND m.application_id=e.application_id
 WHERE e.source_kind='INTERACTION' AND m.kind IN ('NOTE','TRANSCRIPT') ON CONFLICT DO NOTHING;

-- Once mapped, neither the source identity nor the retained quote may drift.
CREATE FUNCTION guard_mapped_evidence_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF EXISTS(SELECT 1 FROM interaction_evidence_sources WHERE evidence_id=OLD.id)
 THEN RAISE EXCEPTION 'Immutable mapped evidence'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER immutable_mapped_evidence BEFORE UPDATE ON evidence
 FOR EACH ROW EXECUTE FUNCTION guard_mapped_evidence_history();
