# Dependency-ordered implementation backlog
Each task is a small PR/commit with tests. No time estimates promised; external integration spike runs early to identify blockers, actual voice implementation last.

| Task | Depends | Deliverable | Exit tests |
|---|---|---|---|
| T00 | none | Read spec, verify fixture generator/oracle, confirm provider capability and test credentials/allowlists; record ADRs | fixture verifier passes; live prerequisites documented |
| T01 | T00 | Initialize Next.js, TS, Prisma, Docker Postgres, scripts, env template, roles and seed | local run/reset, role tests |
| T02 | T01 | Application/borrower/fact/evidence schemas, state machine, events and outbox | atomic transition, duplicate event and ownership tests |
| T03 | T02 | Minimal admin case detail and manual create; placeholder PDF through real renderer | walking skeleton persisted; no fake completed status |
| T04 | T02 | Private PDF upload, hash, quarantine, worker leases and jobs | A08, A17 subset |
| T05 | T04 | Real model extraction adapter, schema validation, source evidence, facts selection | A09, A19 |
| T06 | T05 | Pure financial engine, verified assumptions and forecast, workbench tables | A10 |
| T07 | T06 | Discrepancy detection, analyst queue, resolution, recalculation, version gates | A11, A12, A14 |
| T08 | T06,T07 | Seed one fictional lender JSON, deterministic matching and explanation UI | A13 |
| T09 | T08 | Credit approval, structured CAM synthesis, renderer, revision/approval | A15 |
| T10 | T09 | Email adapter, allowlist, submission outbox and receipt state | A16,A17 |
| T11 | T02,T10 | Invitation, email OTP, scoped borrower session, resume | A06,A18 |
| T12 | T05,T11 | Adaptive text onboarding, confirmation, document-first, help task | A07 |
| T13 | T02 | XLSX import/preview/dedupe, lead detail | A01 |
| T14 | T11,T13 | Actual voice adapter, consent/FAQ, disposition, callback, webhook and invite | A02–A05 |
| T15 | all | Full CI, live smoke, demo script, reset, bug fixes, record release evidence | A01–A20 |

Milestones: A = T01–03 skeleton; B = T04–05 documents; C = T06–07 credit; D = T08–10 policy/CAM; E = T11–12 DIY; F = T13–15 lead/voice. At each milestone show working previous flow. Do not start field copilot, second lender, sanction or other BRD functionality until A20 passes or explicit scope change.

## Initial coding-agent prompt
Read AGENTS.md and docs/VS-01.md, ARCHITECTURE.md, ACCEPTANCE.md, TASKS.md and fixture README. Implement T00 only. Inspect synthetic data and run verifier. Identify missing provider credentials/capabilities without inventing integrations. Produce a concise implementation plan and ADRs for T01; do not scaffold deferred features. Then implement T01 only when directed. Keep master BRD unchanged.


## Implementation status after T14/T15

T14 implements the explicitly approved browser-call demo transport; see [T14](T14.md). T15 adds CI, replay release checks, fresh-case evidence and owned demo reset; see [T15](T15.md). Original physical-phone/live model/mailbox acceptance is not claimed from replay, and release remains gated on actual live evidence. Master BRD unchanged.

Deployment preparation: Railway web/worker in one container plus a private volume and dedicated Supabase Postgres. Configuration, verified TLS/migration handling, additive bootstrap, API-role lockdown and container smoke are documented in [RAILWAY.md](RAILWAY.md). Hosted deployment/provider gates remain pending.
