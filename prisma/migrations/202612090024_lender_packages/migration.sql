CREATE TABLE lender_packages (
 id uuid PRIMARY KEY,
 application_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 product_id uuid NOT NULL,
 publication_id uuid NOT NULL,
 analysis_id uuid NOT NULL,
 actor_id uuid NOT NULL REFERENCES users(id),
 basis text NOT NULL,
 recipient text NOT NULL,
 repayment_review text NOT NULL,
 status text NOT NULL DEFAULT 'CREDIT_APPROVED' CHECK(status IN
  ('CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED','QUEUED','SENDING','ACCEPTED','REPLAY_ACCEPTED','FAILED','CANCELLED','UNKNOWN_DELIVERY')),
 mode text NOT NULL CHECK(mode IN ('replay','live')),
 object_key text,
 sha256 text,
 consent_event_id uuid REFERENCES workflow_events(id),
 cam_approval_id uuid REFERENCES workflow_events(id),
 provider_message_id text UNIQUE,
 sent_at timestamptz,
 issue text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(application_id,tenant_id) REFERENCES applications(id,tenant_id),
 FOREIGN KEY(analysis_id,application_id) REFERENCES analyses(id,application_id),
 FOREIGN KEY(publication_id,product_id,tenant_id) REFERENCES lender_catalog_publications(version_id,product_id,tenant_id),
 UNIQUE(application_id,product_id,basis),
 CHECK((object_key IS NULL)=(sha256 IS NULL))
);
CREATE UNIQUE INDEX one_dispatched_lender_package ON lender_packages(application_id,product_id)
 WHERE status IN ('QUEUED','SENDING','ACCEPTED','REPLAY_ACCEPTED','UNKNOWN_DELIVERY');

CREATE FUNCTION guard_lender_package_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF ROW(NEW.id,NEW.application_id,NEW.tenant_id,NEW.product_id,NEW.publication_id,NEW.analysis_id,
        NEW.actor_id,NEW.basis,NEW.recipient,NEW.repayment_review,NEW.mode,NEW.created_at)
 IS DISTINCT FROM ROW(OLD.id,OLD.application_id,OLD.tenant_id,OLD.product_id,OLD.publication_id,OLD.analysis_id,
        OLD.actor_id,OLD.basis,OLD.recipient,OLD.repayment_review,OLD.mode,OLD.created_at)
 OR (OLD.sha256 IS NOT NULL AND ROW(NEW.sha256,NEW.object_key) IS DISTINCT FROM ROW(OLD.sha256,OLD.object_key))
 OR OLD.status IN ('ACCEPTED','REPLAY_ACCEPTED','UNKNOWN_DELIVERY')
 THEN RAISE EXCEPTION 'Immutable lender package snapshot'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER lender_package_snapshot BEFORE UPDATE ON lender_packages
 FOR EACH ROW EXECUTE FUNCTION guard_lender_package_snapshot();
CREATE TRIGGER lender_package_history BEFORE DELETE ON lender_packages
 FOR EACH ROW EXECUTE FUNCTION immutable_history();
