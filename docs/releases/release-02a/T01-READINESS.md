# T01 implementation notes

The `INTELLIGENCE_02A` rollout flag enables application readiness in the borrower portal, case workspace and assigned field brief. It defaults to false. These views derive progress from the existing profile revision, borrower confirmation, current document and hash-bound document review. Deferral is recorded in existing workflow events and keeps the requirement incomplete. The same evidence basis suppresses the deferred question until relevant evidence or status changes.

The borrower readiness API returns the next safe question and application-level action ownership. The action uses the existing borrower session, case match, same-origin write and application version checks. Requested help follows the existing assistance workflow. Staff can see prospective document requirements from current non-legacy lender publications. Matching document types are shown once for the existing case and reuse the evidence accepted by lender matching. Current lender rules do not express document-specific entity or period constraints.

This increment uses deterministic wording. Remaining Release 02A work includes composite PDF parsing and evidence-linked prefill, expanded concierge and handoff including consent, dual mock bureau with approval invalidation, analyst drafts and CAM observations.

## Verification

- The addendum verifier and the earlier fixture check passed.
- `pnpm release:check` passed in isolated replay with readiness, guided funding, voice, field appointments and lender catalog features enabled. Type checking, production build, 71 unit tests and 68 browser tests passed.
- Browser checks covered deferral after reload, unauthorized case rejection, shared field briefing, and one reviewed document requirement across two lender products. The borrower readiness panel was captured and reviewed at 360 px and 1440 px.
- The full Release 02A acceptance suite is pending. This increment stays behind the rollout flag.
