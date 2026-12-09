CREATE TABLE field_appointments (
 id uuid PRIMARY KEY,
 application_id uuid NOT NULL,
 tenant_id uuid NOT NULL,
 borrower_session_id uuid NOT NULL,
 assignee_id uuid REFERENCES users(id),
 kind text NOT NULL CHECK(kind IN ('CALLBACK','VISIT')),
 preferred_at timestamptz NOT NULL,
 borrower_note text NOT NULL CHECK(length(borrower_note) BETWEEN 10 AND 2000),
 status text NOT NULL DEFAULT 'REQUESTED'
  CHECK(status IN ('REQUESTED','SCHEDULED','IN_PROGRESS','COMPLETED','CANCELLED')),
 starts_at timestamptz,
 ends_at timestamptz,
 version integer NOT NULL DEFAULT 1 CHECK(version>0),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(application_id,tenant_id) REFERENCES applications(id,tenant_id),
 FOREIGN KEY(borrower_session_id,application_id) REFERENCES borrower_sessions(id,application_id),
 CHECK((assignee_id IS NULL AND starts_at IS NULL AND ends_at IS NULL)
    OR (assignee_id IS NOT NULL AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND ends_at>starts_at))
);
CREATE UNIQUE INDEX field_appointment_open_per_case ON field_appointments(application_id)
 WHERE status IN ('REQUESTED','SCHEDULED','IN_PROGRESS');
CREATE INDEX field_appointment_assignee ON field_appointments(assignee_id,starts_at,ends_at)
 WHERE status IN ('SCHEDULED','IN_PROGRESS');
