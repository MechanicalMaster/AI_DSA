# Versioned lender catalog

Workspace administrators can create and explicitly publish policy drafts for Fictional Bank A and Fictional NBFC B. The catalog accepts typed thresholds, evidence requirements, terms and document requirements. Each edit creates a new immutable revision. Publishing requires the latest revision and an explicit review note. Prior versions and publications remain available.

Migration 23 maps the synthetic Bank A policy into the catalog using its existing ID. Fresh replay databases get the same mapping during policy seeding. New catalog revisions use separate tables, so publishing a draft cannot displace the policy used by the existing underwriting and CAM paths. The LENDER_V2 switch defaults to off.

A private backup and restore with migrations 22 and 23 preserved 53 existing tables and verified six stored objects. Evidence is in `.private/backups/r02-t01-2026-12-09T04-59-36.430Z/report.json`. The catalog test covered invalid field/operator combinations, admin-only access, explicit publication, prior-version retention, and unchanged legacy policy rows.

The catalog covers creating and publishing drafts. Scheduled effective dates, configurable recipients, ranking, deviation review, and independent packages remain open.

## Preliminary case view

The policy workbench shows new catalog publications beside the existing Bank A evaluation. The preview recomputes on page load using current reviewed facts and document hashes. It reports missing evidence, mandatory failures and deviations separately. Unpublished revisions stay out of the preview. Bureau remains unknown until a reviewed bureau intake exists. The preview makes no writes to analysis, case status, approvals, consent, CAM, or submissions.

Matching is a read-only preview. Persisted evaluations and event-driven refresh, shared requirement records, cost ranking, reviewed bureau evidence, and per-lender submission remain open. Typecheck and 68 unit tests passed, including exact decimal thresholds and missing evidence. Appointment, catalog, original policy and submission browser checks passed before adding the preview. The preview test verifies the published version on a fresh case and checks that the case has no approvals.

The final isolated run with appointment and lender flags on passed all three focused browser checks. Evidence is in `.private/release/r02-catalog-final.log`. Migrations 22 and 23 were applied to the running demo with both flags off. The protected case, CAM hash and submission count matched the pre-migration record. One legacy Bank A policy link was backfilled. Public readiness returned HTTP 200.
