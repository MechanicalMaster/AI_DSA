ALTER TABLE borrower_sessions ADD CONSTRAINT borrower_session_case_unique UNIQUE(id,application_id);
CREATE TABLE borrower_messages (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), session_id uuid NOT NULL,
 client_message_id uuid NOT NULL, field text NOT NULL, value text NOT NULL, basis_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,client_message_id), UNIQUE(id,application_id),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id)
);
CREATE TRIGGER immutable_borrower_messages BEFORE UPDATE OR DELETE ON borrower_messages FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE borrower_confirmations (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), session_id uuid NOT NULL, field text NOT NULL,
 fact_id uuid NOT NULL, source_fact_id uuid, message_id uuid, basis_hash text NOT NULL, revision integer NOT NULL, request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,field,revision), UNIQUE(application_id,request_id),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id),
 FOREIGN KEY(fact_id,application_id) REFERENCES facts(id,application_id),
 FOREIGN KEY(source_fact_id,application_id) REFERENCES facts(id,application_id),
 FOREIGN KEY(message_id,application_id) REFERENCES borrower_messages(id,application_id),
 CHECK((source_fact_id IS NULL)<>(message_id IS NULL))
);
CREATE TRIGGER immutable_borrower_confirmations BEFORE UPDATE OR DELETE ON borrower_confirmations FOR EACH ROW EXECUTE FUNCTION immutable_history();
CREATE TABLE borrower_help_requests (
 id uuid PRIMARY KEY, application_id uuid NOT NULL REFERENCES applications(id), session_id uuid NOT NULL,
 task_id uuid NOT NULL REFERENCES manual_tasks(id), note text NOT NULL, request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(application_id,request_id),
 FOREIGN KEY(session_id,application_id) REFERENCES borrower_sessions(id,application_id)
);
CREATE TRIGGER immutable_help_requests BEFORE UPDATE OR DELETE ON borrower_help_requests FOR EACH ROW EXECUTE FUNCTION immutable_history();
