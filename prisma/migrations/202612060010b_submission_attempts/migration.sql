-- A definitely unsent/rejected attempt must not prevent a newly approved revision.
ALTER TABLE submissions DROP CONSTRAINT submissions_application_id_key;
ALTER TABLE submissions ADD CONSTRAINT one_submission_per_cam UNIQUE(cam_id);
CREATE UNIQUE INDEX one_active_submission_per_case ON submissions(application_id) WHERE status NOT IN ('FAILED','CANCELLED');
