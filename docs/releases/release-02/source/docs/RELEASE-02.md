# Release 02 | combined delivery contract
## Goal
One borrower moves from existing cold-lead invitation into a voice/text DIY session, requests a visit, receives AI-assisted field servicing, then is assessed against two independently versioned lender products. Demonstrate context continuity, evidence-grounded adaptive questions and explainable policy differences. Preserve the existing VS-01 CAM/email path; extend it minimally for per-lender packages using the existing controlled template (not two distinct templates; VS-07).

## Scope and decisions
| Area | In scope | Deferred |
|---|---|---|
| VS-03 | Hindi/English voice and text, typed dynamic UI, document-first, resume, manual appointments, email abandonment reminder | accountant scoped portal (VS-02), automated callback dialing (VS-09) |
| VS-04 | briefing, real streaming transcript, suggestions, verified private playback or screen fallback, images/GPS, visit report, multiple visits | offline capture/sync, territory routing, biometric/identity inference |
| VS-06 | two fictional lenders, one product each, no-code rules, versioning, preliminary matching, cost ranking, deviation workflow, deduplicated document tasks, independent submissions | multiple products per lender, nested conditional rules, live lender policies, automated lender queries, second CAM template |
| Narrow bridges | borrower confirmation and conflict review, requirement identity/coverage, per-lender approval and sharing | full VS-02 communications, VS-05 transaction analytics/bureau mock API and scenario forecasts |

Use VS-01 financial results, one base forecast, existing five ratios; add only manually reviewed evidence-backed values needed by policies (e.g. synthetic bureau score, collateral declaration). Unknown if absent; do not manufacture scores. Borrower sees status, requirements, confirmed declarations, not internal analyses/ranking. Internal cost ranking is not a loan offer. Lender remains final decision maker.

## Shared journey / gates
1. Existing verified invitation → DIY text or microphone. Borrower confirms amount/purpose/business facts; upload-first when desired.
2. Assistance request → staff schedules manual slot on same case; borrower resumes anytime. Field user assigned to specific meeting gets least-privilege case context.
3. Explicit consent → meeting stream, transcript/facts/suggestions; separate photo/GPS permissions. End → review report → publish proposals; conflicts route to existing credit review. No overwrite of reviewed facts.
4. Document extraction / fact selection → existing analysis pipeline → preliminary evaluation for both current policies. Missing evidence produces requirement records, not auto-email.
5. Analyst resolves existing material concerns and approves current analysis for selected lender(s); each lender must independently pass hard/document rules and have any deviation disposition recorded. Pending deviation may be sent only as explicitly exception-seeking package if analyst authorizes and lender permits consideration; never marked eligible/approved by lender. Default demo blocks pending deviations.
6. Reuse CAM renderer with selected lender details, evaluation, terms, deviation status and exact version. Explicit consent and separate credit/CAM/send approvals. Test submission status independent; preserve prior sent snapshots.

## Roles
Admin manages appointments, staff assignments, policies and operational settings; analyst reviews evidence, conflicts, deviations, CAM/send; field executive accesses assigned visits only, captures observations and drafts reports; borrower accesses verified own case and invites no third party in this release. Existing analyst access remains unchanged. Policy publisher must have admin permission; separate reviewer role not required for demo but explicit review/publish action and audit required.

## BRD traceability
M2.01/04 reuse + regression; M2.02–08 extended (M2.08 email only); M2.09 deferred. M3.01–08 implemented, M3.04 device-dependent verified playback fallback. M7.01–09 implemented within one product/lender, simple operators and existing template. M5/M6 bridge only; M8.05–06 extended for independent submissions, other M8 deferred. Original BRD §5–8 shared data/AI/UI/security retained. See coverage file for individual mapping.

## Demo narrative
Shree Electricals, fictional FY26 revenue INR 6.2 Cr, INR 30L inventory request, CC INR 50L with INR 45L drawn. Voice in Hindi captures purpose without repeating extracted turnover; browser reload resumes. Merchant requests visit. During consensual visit merchant says CC fully utilised, AI asks how much incremental stock/when cash returns, flags conflict with reviewed 90% utilisation (not silently overwritten); executive clarifies that statement referred to a different date, records evidence; analyst reviews. Existing GST discrepancy resolved with original fixture. Bank A baseline passes; NBFC B initially unknown bureau, later passes with reviewed synthetic score 720 but deviable leverage threshold 1.0x (actual 1.044x). Analyst can reject exception or request it; separate alternate policy revision permits 1.1x and yields two eligible lenders. Compare deterministic costs, select each, generate separate existing-layout CAMs and send to approved test mailboxes. A hard-fail variant proves no AI override. All values synthetic.

## Non-goals and completion
No production telephony expansion, lending authorization, real bank data, new forecasting methods, credit score model, general-purpose agent framework or standalone mobile app. Measure actual speech latency, suggestion relevance, completion/resume, rule reproducibility and email delivery. No assertion of commercial productivity improvement. Release gates: all ACCEPTANCE tests and VS-01 suite, responsive screens, accessible controls, no high-severity security defects, documented provider/device limitations.
