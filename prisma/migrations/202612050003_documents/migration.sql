CREATE TABLE documents (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id),
 type text NOT NULL DEFAULT 'UNKNOWN', sha256 text NOT NULL, object_key text NOT NULL UNIQUE,
 status text NOT NULL DEFAULT 'QUARANTINED' CHECK(status IN ('QUARANTINED','READY','MANUAL_REVIEW','REJECTED')),
 version integer NOT NULL DEFAULT 1, replaces_id uuid, mime text NOT NULL, size integer NOT NULL CHECK(size>0 AND size<=20971520),
 entity text, period text, page_count integer, issue text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(application_id,sha256), UNIQUE(id,application_id),
 FOREIGN KEY(replaces_id,application_id) REFERENCES documents(id,application_id)
);
ALTER TABLE evidence ADD COLUMN document_id uuid;
ALTER TABLE evidence ADD CONSTRAINT evidence_document_fk FOREIGN KEY(document_id,application_id) REFERENCES documents(id,application_id);
ALTER TABLE evidence ADD CONSTRAINT evidence_document_source CHECK(
 (source_kind='DOCUMENT' AND document_id=source_id AND document_id IS NOT NULL)
 OR (source_kind='INTERACTION' AND document_id IS NULL)
) NOT VALID;
ALTER TABLE jobs ADD COLUMN lease_token uuid;
CREATE INDEX jobs_poll ON jobs(type,status,run_after);
