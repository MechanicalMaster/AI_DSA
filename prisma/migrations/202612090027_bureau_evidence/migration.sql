ALTER TABLE documents DROP CONSTRAINT documents_declared_type_check;
ALTER TABLE documents ADD CHECK(declared_type IN ('FINANCIALS','BANK','GST','BUREAU'));
ALTER TABLE bureau_requests DROP CONSTRAINT bureau_requests_scenario_check;
ALTER TABLE bureau_requests ADD CHECK(scenario IN ('STANDARD','NO_HIT','THIN_FILE','TIMEOUT','SUBJECT_MISMATCH',
 'PARTIAL','STALE','CONSUMER_SCORE_650','COMMERCIAL_RANK_7','PDF_IMPORT'));
ALTER TABLE bureau_requests DROP CONSTRAINT bureau_requests_subject_id_consent_id_scenario_key;
CREATE UNIQUE INDEX bureau_api_request_once ON bureau_requests(subject_id,consent_id,scenario) WHERE scenario<>'PDF_IMPORT';
ALTER TABLE bureau_requests ADD COLUMN source_document_id uuid UNIQUE, ADD COLUMN report_id uuid;
ALTER TABLE bureau_requests ADD FOREIGN KEY(source_document_id,application_id) REFERENCES documents(id,application_id);
ALTER TABLE bureau_requests ADD FOREIGN KEY(report_id,application_id) REFERENCES bureau_reports(id,application_id);
ALTER TABLE bureau_requests ADD CHECK((scenario='PDF_IMPORT')=(source_document_id IS NOT NULL));
CREATE TABLE bureau_report_evidence (
 report_id uuid NOT NULL, application_id uuid NOT NULL,
 row_key text NOT NULL, evidence_id uuid NOT NULL,
 FOREIGN KEY(report_id,application_id) REFERENCES bureau_reports(id,application_id),
 FOREIGN KEY(evidence_id,application_id) REFERENCES evidence(id,application_id),
 PRIMARY KEY(report_id,row_key)
);
CREATE TRIGGER immutable_bureau_report_evidence BEFORE UPDATE OR DELETE ON bureau_report_evidence
 FOR EACH ROW EXECUTE FUNCTION immutable_history();

ALTER TABLE bureau_consents ADD COLUMN share_allowed boolean NOT NULL DEFAULT false CHECK(granted OR NOT share_allowed);
