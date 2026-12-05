# Architecture | VS-01
## Decisions
Modular monolith: Next.js/TypeScript (Node runtime), PostgreSQL + Prisma, private S3-compatible storage (local filesystem adapter in dev), Zod schemas, decimal arithmetic, Postgres durable jobs/outbox, provider-neutral LLM/voice/email adapters, HTML-to-PDF renderer. Pin stable compatible package versions at setup, commit lockfile. Use one web process and one worker process; no Kafka, vector DB, separate agent services or workflow SaaS. Integration provider choice is a spike, not a locked vendor. Use a real provider supporting approved India test call, verified callbacks and bidirectional audio; if unavailable mark live gate blocked. Use actual email provider with sandbox/allowlist. No external bank APIs.

```mermaid
flowchart TD
 A[Admin] --> W[Web/API]
 B[Borrower] --> W
 C[Analyst] --> W
 W --> DB[(Postgres: authoritative state)]
 W --> O[(Private object storage)]
 DB --> J[Durable worker]
 J --> L[LLM / document adapter]
 J --> F[Financial and policy pure functions]
 J --> P[PDF renderer]
 J --> E[Email adapter]
 J --> V[Voice adapter]
 V --> W
 E --> W
 J --> DB
 J --> O
```

## Module boundaries
`src/domain/{leads,applications,facts,documents,financials,credit,policy,cam}` own data and domain rules. `src/workflows` owns transitions/outbox; `src/adapters` owns provider implementations; `src/app` owns screens and HTTP. No UI or provider calls inside pure financial/policy functions. `src/worker` handles jobs. Keep provider SDK specifics behind interfaces. Test adapters return recorded fixture outputs only in explicitly labeled replay, never in live mode.

## Data model (implementation contract)
UUID PKs; tenant_id on staff-owned rows; timestamps UTC; INR decimal(20,2), ratios decimal(18,8), no floating-point money. Foreign keys and case scoping mandatory. All mutating rows have created_at/updated_at and optimistic version where appropriate. Use enum/check constraints on states. JSON payloads schema-versioned.

| Table | Required columns beyond IDs/timestamps | Constraints |
|---|---|---|
| users | role ADMIN/ANALYST, auth_subject, active | unique auth_subject |
| leads | lead_ref, business_name, contact_name, phone_nullable, email_nullable, city, category, status, suppressed_at, version | unique tenant+lead_ref; unique normalized business+phone when present |
| borrowers | display_name, constitution_nullable, tenant_id | no duplicated borrower for same converted lead |
| applications | lead_id nullable, borrower_id, analyst_id, state, version, current_analysis_id, current_cam_id, requested_amount_nullable | unique active application per lead; case access enforced |
| invitations | application_id, email, token_hash, expires_at, revoked_at | opaque random token; hashed at rest |
| otp_challenges | invitation_id, code_hash, expiry, attempts, consumed_at | single use; bounded attempts; rate limit |
| borrower_sessions | application_id, verified_email, session_hash, expiry | scoped to one application |
| consents | lead_id/application_id, purpose CONTACT/RECORD/ONBOARD/SHARE, value, timestamp, channel, evidence_id | append-only, latest event governs |
| interactions | lead_id/application_id, channel CALL/CHAT, provider_id, transcript_json, disposition, duration, summary, intent | unique provider_id; no recording/transcript if not authorised |
| documents | application_id, type, sha256, object_key, status, version, replaces_id, mime, size, entity, period | unique case+hash; no overwrite originals |
| evidence | application_id, document_id or interaction_id, page/row/utterance, quote, source_hash | exactly one source, case match |
| facts | application_id, key, entity_key, period, value_json, unit, origin DECLARED/EXTRACTED/REVIEWED, evidence_id, supersedes_id, status | immutable assertions; reviewed selection separate |
| fact_selections | application_id, key, entity_key, period, fact_id, selected_by | unique composite; no destructive overwrite |
| analyses | application_id, input_hash, inputs_json, metrics_json, forecast_json, calc_version, model_run_id | immutable snapshot; unique case+input_hash+calc_version |
| credit_findings | application_id, analysis_id, fingerprint, type, severity, evidence_ids, rationale, status | carry open material issue forward across runs |
| credit_queries | finding_id, assignee_id, status, resolution, resolution_evidence_id, resolved_by | reason+evidence required to resolve |
| policies | lender_name, product, version, published_at, rules_json, terms_json | immutable version; seeded only |
| evaluations | analysis_id, policy_id, results_json, decision | immutable per analysis+policy version |
| approvals | application_id, kind CREDIT/CAM, snapshot_hash, actor_id, status, invalidated_at | exact version binding; append-only history |
| cams | application_id, analysis_id, evaluation_id, revision, sections_json, object_key, sha256, status | unique case+revision; immutable approved artifacts |
| submissions | application_id, cam_id, recipient, status, provider_message_id, idempotency_key, sent_at, sha256 | unique idempotency key; no blind resend |
| workflow_events | event_id, type, application_id/lead_id, actor, occurred_at, correlation_id, causation_id, payload, idempotency_key | append-only; unique idempotency key |
| jobs | type, payload, status, attempt, run_after, lease_until, last_error, idempotency_key | unique key; lease and bounded retries |
| model_runs | case_id, purpose, model, prompt_version, schema_version, input_hash, status, duration_ms | no secrets or raw sensitive logs |

## HTTP contracts
JSON envelope `{data, requestId}` / `{error:{code,message,details},requestId}`. 400 invalid, 401 unauthenticated, 403 forbidden, 404 inaccessible, 409 stale version/approval, 422 unresolved prerequisites, 429 rate limit. POST mutations accept Idempotency-Key and expectedVersion where applicable. All server mutations validate roles and case scope; never trust client IDs without lookup.

| Method/path | Input → result |
|---|---|
| POST /api/leads/import/preview | multipart XLSX → row errors, normalized preview token |
| POST /api/leads/import/commit | preview token → imported/skipped counts |
| POST /api/leads/:id/call | approved phone, consent reference → call job ID |
| POST /api/webhooks/voice | signed provider event → deduplicated acknowledgment |
| POST /api/leads/:id/invite | confirmed email, consent → invite job (also voice tool) |
| POST /api/invitations/:token/otp | → challenge ID, generic acknowledgment |
| POST /api/invitations/:token/verify | challenge ID, code → scoped session cookie |
| GET /api/applications/:id | role-filtered case snapshot |
| POST /api/applications/:id/chat | message, client_message_id → validated next question + proposed facts |
| POST /api/applications/:id/facts/confirm | field/value/evidence → assertion/selection |
| POST /api/applications/:id/documents | multipart PDF, optional replaces_id → document ID/job |
| GET /api/documents/:id/view | authorized stream; no public URL |
| POST /api/applications/:id/analysis | → recompute job; normally triggered by parsed event |
| POST /api/queries/:id/resolve | reason, evidence ID, expectedVersion → resolution + recompute |
| POST /api/applications/:id/credit-approve | analysis/evaluation IDs + version → approval |
| POST /api/applications/:id/cam | credit approval ID → draft job |
| PATCH /api/cams/:id | sections, expectedVersion → new revision |
| POST /api/cams/:id/approve | PDF hash, expectedVersion → approval |
| POST /api/cams/:id/send | approved recipient, consent ID → submission job |
| POST /api/webhooks/email | signed provider event → delivery status |

## Orchestration
Transaction writes state + event + outbox job together. Worker claims using row lock SKIP LOCKED, leases, heartbeats, max 3 attempts with 10/30/90 second delays (proposed); stale lease recovered. Permanent invalid input is manual-review, not retried. Use provider idempotency keys if available. If provider accepted but response lost and provider cannot deduplicate, set UNKNOWN_DELIVERY and reconcile manually; never blindly resend. Validate webhook signatures, freshness and unique event IDs before enqueue. Do not hold DB transaction across external calls.

Key events: lead.imported → call.requested → call.completed → invite.requested → invite.sent → borrower.verified → fact.confirmed/document.uploaded → document.parsed → analysis.completed → query.raised/resolved → policy.evaluated → credit.approved → cam.generated → cam.approved → submission.sent. `input_hash` covers selected facts, document versions, assumptions and calculation version; approval snapshot additionally binds policy version, query dispositions and CAM hash. Material change invalidates approvals in same transaction. Worker checks version before persisting result; discard stale computation. Out-of-order extraction cannot regress document state.

## Security and operational defaults
Live mode requires configured exact test phone and mailbox allowlists, explicit contact/sharing consent, admin action and provider credentials. Replay mode has no external network sends. OTP: 6 digits, 10 min, 5 attempts, rate limit per invite/IP; invitation 72h, session 30 min idle/24h absolute; hashed token/OTP (keyed HMAC for low entropy code), secure HttpOnly SameSite cookies and CSRF protection. Upload max 20 MB, PDF magic bytes/MIME validation, reject encrypted PDF, page cap 100, private quarantine and scanning before parse; disable active content execution. Treat PDFs/transcripts as hostile input, no prompt-directed tools or secrets. Use signed webhooks, least privilege, encrypted transport/storage, secrets env only. Synthetic data only; retention default 30 days for demo artifacts with explicit purge/reset; audit access restricted. Never log raw OTPs, tokens, phone/audio or documents. No real production compliance claim.

## Local run and configuration
Suggested commands: `pnpm install`, `docker compose up -d postgres`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, `pnpm worker`, `pnpm test`, `pnpm test:e2e`. Implement these scripts during T01; not present yet. Env contract: DATABASE_URL, APP_BASE_URL, SESSION_SECRET, OTP_SECRET, STORAGE_DRIVER/ROOT or S3 endpoint/bucket/key, MODE=replay|live, LLM_API_KEY/MODEL, VOICE_API_KEY/WEBHOOK_SECRET, EMAIL_API_KEY/WEBHOOK_SECRET/FROM, TEST_PHONE_ALLOWLIST, TEST_EMAIL_ALLOWLIST. Use .env.example without secrets. Tests use fixed clock 2026-04-01 and fixture IDs; live UI timestamps actual, financial as-of remains fixture date. Admin can reset synthetic case only; no arbitrary production reset. Observe job failures, extraction duration, token usage and provider IDs, without PII.
