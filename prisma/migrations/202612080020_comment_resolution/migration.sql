ALTER TABLE query_resolutions ADD COLUMN resolution_method text NOT NULL DEFAULT 'DOCUMENT' CHECK(resolution_method IN ('DOCUMENT','COMMENT'));
ALTER TABLE query_resolutions ALTER COLUMN adjustment_fact_id DROP NOT NULL, ALTER COLUMN adjustment_inr DROP NOT NULL, ALTER COLUMN residual_inr DROP NOT NULL;
ALTER TABLE query_resolutions DROP CONSTRAINT query_resolutions_residual_inr_check;
ALTER TABLE query_resolutions ADD CONSTRAINT query_resolution_basis CHECK((resolution_method='DOCUMENT' AND adjustment_fact_id IS NOT NULL AND adjustment_inr IS NOT NULL AND residual_inr IS NOT NULL AND residual_inr=0) OR (resolution_method='COMMENT' AND adjustment_fact_id IS NULL AND adjustment_inr IS NULL AND residual_inr IS NULL));
