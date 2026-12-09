# Versioned lender catalog

Workspace administrators can create and explicitly publish policy drafts for Fictional Bank A and Fictional NBFC B. The catalog accepts typed thresholds, evidence requirements, terms and document requirements. Each edit creates a new immutable revision. Publishing requires the latest revision and an explicit review note. Prior versions and publications remain available.

Migration 23 maps the synthetic Bank A policy into the catalog using its existing ID. Fresh replay databases get the same mapping during policy seeding. New catalog revisions use separate tables, so publishing a draft cannot displace the policy used by the existing underwriting and CAM paths. The LENDER_V2 switch defaults to off.

A private backup and restore with migrations 22 and 23 preserved 53 existing tables and verified six stored objects. Evidence is in `.private/backups/r02-t01-2026-12-09T04-59-36.430Z/report.json`. The catalog test covered invalid field/operator combinations, admin-only access, explicit publication, prior-version retention, and unchanged legacy policy rows.

The catalog covers creating and publishing drafts. Scheduled effective dates, configurable recipients, ranking, deviation review, and independent packages remain open.
