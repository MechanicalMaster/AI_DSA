# Architecture delta — extend VS-01
## Baseline and migration
Inspect actual repo first; map these proposed names to existing Prisma schema, routes, jobs, auth and design components. Original VS-01 chose Next.js/TypeScript, PostgreSQL/Prisma, Zod, private storage and durable jobs. Retain implemented equivalents; no rewrite. Backup, additive migration, backfill legacy policy/product/submission IDs, compare counts/hashes, deploy with feature flags, roll back flags rather than destructive down migration. Legacy flows remain callable. No raw audio in relational DB.

```mermaid
flowchart LR
 DIY[Borrower voice/text] --> API[Existing API / scoped session]
 F[Field copilot] --> API
 API --> M[Media adapter / STT / TTS]
 API --> DB[(Existing Postgres + evidence)]
 API --> O[Private media storage]
 DB --> J[Existing worker / outbox]
 J --> AI[Typed onboarding / meeting / vision]
 J --> FE[Existing finance engine]
 FE --> P[Deterministic policy engine v2]
 P --> LC[Per-lender cases / approvals]
 LC --> CAM[Existing CAM / email]
 J --> DB
```
## Schema additions (all scoped tenant+application, UTC, UUID, version, FK)
| Entity | Columns / constraints |
|---|---|
| conversation_checkpoint | application unique, last_turn_id, pending_component_json, language, stage, version, last_meaningful_activity, declaration_submitted_at |
| conversation_turn | conversation_id, client_message_id unique per session/case, role, final_text, evidence_id, model_run_id, created_at; raw media optional private key |
| assistance_request / appointment | case, type, requested_window, assigned_field_user, schedule_start/end, status, note, consent_id; prohibit overlap for active same user |
| visit | appointment_id, application_id, executive_id, state, started/ended, active_consent_id, report_revision, version |
| media_stream / transcript_segment | visit or conversation FK, provider_stream_id, consent interval, state; segment unique stream+provider_segment_id, sequence, start/end ms, final_text, speaker label optional (unknown allowed) |
| suggestion | visit_id, topic, question, reason, evidence_ids, state ACTIVE/DISMISSED/ASKED/SUPERSEDED, source_cursor, created_at |
| visit_media | visit_id, kind PHOTO/LOCATION/AUDIO, private_key/hash optional, category, captured_at, coordinates/accuracy optional, consent_id, scan_status |
| visit_report | visit_id, revision, body_json, evidence_ids, edit_reason, status, published_by; unique visit+revision |
| fact / evidence extension | add source types VISIT_SEGMENT, PHOTO, MANUAL_NOTE, DIY_TURN; exactly one source, case-scoped FK, source hash; immutable assertions and analyst selection reused |
| lender / product | lender stable id, display_name, test_recipient; one product per lender, versioned terms via policy version |
| policy_version | product_id, revision, draft/published/retired, effective_from/to, terms_json, rules_json, publisher, review note, checksum; no active overlap |
| evaluation | extend existing with product, fact selection hash, optional analysis_id, policy_version, results_json, status, comparator_version; unique hash+policy version |
| requirement / requirement_lender | case, subject, type, period_start/end, status, valid_document_ids; unique case+subject+type+period; join requesting policy/rule/lender; preserve history on unlink |
| lender_case | application_id, product_id unique pair, current_evaluation_id, state, selected_by, version; separate from master case |
| deviation_review | lender_case, evaluation_id, rule_id, rationale, evidence_ids, disposition, analyst_id, reason; unique eval+rule |
| approvals/CAM/submission extension | lender_case_id, policy/evaluation version, manifest hash, recipient, consent, approval snapshot; backfill legacy Bank A, preserve legacy uniqueness where safe |
| consent/audit/task | extend purpose RECORD, RETAIN_AUDIO, PHOTO, LOCATION, SHARE_LENDER, REMINDER; reminders unique case+episode, approval action reason |

## API delta (proposed; use existing conventions)
All mutations authenticate, enforce tenant/case/role, CSRF, expectedVersion and idempotency; 409 stale, 422 unmet prerequisites, 403 role, 404 inaccessible, 429 bounded rate. Existing OTP/chat/upload APIs remain.
| Endpoint | Contract |
|---|---|
| GET /applications/:id/onboarding | checkpoint + borrower-safe fact/doc view only |
| POST /applications/:id/chat | clientMessageId, text, language, checkpointVersion → validated next turn/component |
| POST /applications/:id/component-action | opaque actionToken, confirmed typed values → assertion/checkpoint |
| POST /applications/:id/media-session | consentId, purpose, language → short-lived scoped stream token |
| POST /applications/:id/assistance | type, preferred window, note → request |
| GET /appointments | role-filtered queue |
| POST /appointments/:id/assign | fieldUser, start/end, expectedVersion → appointment |
| POST /appointments/:id/visit | → visit id/briefing (assigned user only) |
| POST /visits/:id/consent | purpose, granted, evidence → consent interval |
| POST /visits/:id/stream | active consent, resume cursor → scoped media token |
| POST /webhooks/media | signed provider event → ack/dedupe; verify stream/case |
| GET /visits/:id/events | SSE authorized reconnect cursor; transcript/suggestions/status |
| POST /visits/:id/media | photo multipart or explicit location payload → private evidence/job |
| POST /visits/:id/end | version → report draft job |
| PATCH /visits/:id/report | edited structured body, reason → revision |
| POST /visits/:id/publish | report revision → fact proposals/review tasks |
| GET/POST /lenders | profiles or create (admin) |
| POST /products/:id/policies | copy active to draft or create |
| PATCH /policies/:id | validated rules/terms, version → draft |
| POST /policies/:id/publish | review note, effective date → immutable revision |
| GET /applications/:id/lender-matches | role-filtered current evaluations, rank, evidence, requirements |
| POST /applications/:id/lender-cases | selected product/eval IDs → independent cases |
| POST /lender-cases/:id/deviations/:ruleId | disposition, reason, evidence → reviewed exception status |
| POST /lender-cases/:id/credit-approve | pinned analysis/evaluation/expectedVersion → approval |
| POST /lender-cases/:id/cam | approval id → existing renderer job |
| POST /lender-cases/:id/send | current CAM approval, exact share consent, allowlisted recipient → job |

## Events / invalidation
`turn.finalized`, `component.confirmed`, `assistance.requested`, `appointment.scheduled`, `visit.consent.changed`, `segment.finalized`, `suggestion.generated`, `visit.ended`, `report.published`, `fact.proposed`, `fact.reviewed`, `requirement.changed`, `policy.published`, `evaluation.completed`, `lender_case.selected`, `deviation.reviewed`, `approval.invalidated`, `submission.sent`. Use existing event envelope, transaction state+outbox, worker leases, retries (existing max), idempotency. Media partials ephemeral; final segments dedupe and ordered by sequence, late segments accepted only within authorized interval and before report finalization, otherwise new explicit report revision. Do not hold DB transaction across external calls. Model result checks version/cursor; stale suggestions dropped. Evaluations hash policy+selected facts+document versions+analysis+clock/effective context. Partial eval allowed without analysis; derived field unknown. Recompute affected cases on publication/effective activation (bounded job batches). Distinguish user-facing reminder/visit tasks from credit review; no VS-02 auto-email. Fact materiality registry marks requested amount, purpose, constitution, facility, verified financials and lender rule inputs as material; invalidate stale unsent approval and CAM in same transaction. Mere transcript or suggestion does not invalidate until material assertion/conflict is registered. Open material conflict blocks all relevant approvals even when previous value preserved. Existing submitted snapshots immutable; amendment task only.

## Adapters and safety
Reuse existing provider; add interface `startSession`, `stopSession`, `transcribe`, `synthesize`, `analyzeImage`; use authenticated short-lived token, not browser secrets. Browser getUserMedia permission, stop tracks and server stream on revoke/expiry, no hidden recording. Verify audio output routing on target device; unsupported fallback. Speech/LLM provider spike before implementation: Hindi+English, code switching, latency, consent retention controls, outbound/inbound limits; no vendor selected without repo evidence. SSE with authorized event cursors and reconnect; polling fallback. Existing durable email worker handles reminder/confirmation/test submission; UNKNOWN_DELIVERY manual reconciliation. Exact test allowlist. Private scoped evidence URLs, no public audio/photos, CSRF, rate limits, MIME/scan, encrypted transport/storage, redact logs. Demo retention default existing 30 days; deletion/revocation workflow reviewed before live demo; no real customer data. Prompt injection in transcript/images/notes cannot trigger actions. Record schema/model/prompt version, duration, errors and counts; no raw sensitive telemetry.

## Configuration and deployment
Add feature flags DIY_VOICE, FIELD_COPILOT, LENDER_V2, REMINDER_EMAIL; mode replay/live existing. Media provider env keys mapped during T00; credentials never committed. Proposed defaults: suggestion debounce 2–4s, max 3 suggestions, speech p95 3s, suggestion p95 5s, reminder inactivity 24h, cap 2/week. Benchmark on target device/network, document actual results. Run migration dry run, seed synthetic lenders idempotently, legacy regression, enable per flag. No external provider contracts or actual code inspected yet.
