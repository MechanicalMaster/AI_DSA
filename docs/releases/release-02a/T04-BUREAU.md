# T04 mock bureau consent and retrieval

The feature is available with `INTELLIGENCE_02A=true`, `MOCK_BUREAU=true` and `MODE=replay`. It resolves subjects from the existing synthetic profile and uses a separate consent decision for each report type. Partners must enter their distinct configured demo credential. Only the assigned analyst can request or read raw results. The borrower sees permission and request status. No outside bureau is contacted.

The queue uses a durable job, case lock and bounded leases. The worker rechecks the active subject and consent before writing a result. One request per consent and scenario suppresses retry duplicates. A timeout has two scheduled retries. Targeted replay browser validation passed for subject separation, cross-subject refusal, no report disclosure to the borrower, late completion after revocation, timeout and idempotency.

The controlled bureau PDF renderer and parser use the same typed report schema as the mock provider. Uploaded PDFs pass the existing inspection and extraction queue. The worker rechecks permission and matches the subject before indexing source rows. Identical API and PDF results share one report. Source disagreement is held for review. The replay browser check passed an actual generated and scanned PDF round-trip and verified exactly two canonical reports after uploading the commercial copy.

## Analyst review and lender decisions

The case review has separate consumer and commercial reports, cited rows, date and coverage, and explicit report review and facility link decisions. Reconciled known balances distinguish business, personal and guaranteed exposures. A proprietor cash-credit overlap is held out of the combined total until a human reconciles it. Available reviewed financial cash-credit limits are compared to the bureau limit source as a possible discrepancy. This implementation does not infer a match from a lender name or add unlinked guarantees to outstanding debt.

The lender catalog can create two explicit synthetic policy drafts for normal publication. They use a points-based consumer score and a separate commercial rank or reviewed-report requirement. Missing, stale, partial, withdrawn, or conflicting evidence remains unknown. Material changes invalidate affected bureau-bound packages. Prior sent snapshots stay immutable and amendments enter the existing manual-task queue. Bureau consent expiry is checked during evaluation and by the worker.

The bureau-aware lender CAM contains separate synthetic observations, exposure, limitations and cited evidence. Both subject permission for inclusion and the exact existing package consent and approval are required before send. Revocation prevents subsequent retrieval of the affected CAM. The earlier bank policy and CAM retain their previous behavior.

## Analyst copilot

The assigned analyst sees current reviewed evidence, declarations, gaps, and sourced bureau observations on the application. Supported questions use scoped deterministic retrieval with citation or abstention. Draft clarification and correction actions require a reasoned human disposition. Approval opens an internal task. Existing human controls still govern financial corrections, credit approval and submission.

## Verification and rollout

Replay browser checks covered independent permissions, actual PDF normalization and deduplication, reviewed facility links, citation and draft approval, isolated lender versions, CAM contents, permission withdrawal, cancelled unsent packages, and immutable sent snapshots. The bureau and copilot screens were checked at 390 px and 1440 px. An isolated migration over an existing synthetic case preserved its parsed financial document and created no subject or permission automatically.

Set `CREDITOS_ISOLATED_BUILD=true` for a local regression build so the web build uses a separate directory. For an analyst walkthrough in synthetic replay, enable `INTELLIGENCE_02A`, `MOCK_BUREAU`, and `LENDER_V2`. The borrower grants permissions in the existing portal, the assigned analyst opens Synthetic bureau or Analyst copilot from the case, and an admin can create and publish a separate synthetic bureau policy draft from Lender catalog.

The final isolated `pnpm release:check` run passed fixture validation, type checking, production build, 75 unit tests and 73 browser tests. The final package scenario published its own baseline to keep another regression's deliberately failing lender revision from changing the fixture. Live rollout is pending.
