# R02-T00 repository audit — 8 December 2026

Status: PARTIAL. Repository inventory and fixture verification complete; real microphone Hindi/English and verified private-output device spike remain pending. Do not mark T00 passed or begin T01 from this report alone.

## Scope and source

Baseline: `a8861a1`, repository `MechanicalMaster/AI_DSA`, working copy `/Users/ronak/Coding/AI_DSA`. Existing untracked `outputs/` is outside this change. The supplied Release 02 pack is preserved verbatim in `source/`, including its independent test-only oracle. The ZIP SHA-256 is recorded in `SOURCE.sha256`. Existing root guidance, VS-01, architecture, acceptance, fixture README and recent feature amendments were reviewed first. This task adds documentation only; no migration, case reset, consent, approval, invitation or email send is authorized by the audit.

The pack's TASKS.md explicitly says to run R02-T00 only on the initial turn. Release 02 supersedes the old blanket deferral of field/multi-lender features only within its dependency-ordered scope. The master BRD does not expand scope. Preserve the newer comment-based query resolution, non-blocking identity hints, synthetic profile tolerance and SOURCE-claim evidence binding even where older VS-01 text describes stricter PDF-only resolution.

## Implementation mapping

| BRD / target | Existing implementation | Extension required |
|---|---|---|
| M2.01/04 verified resume | `domain/borrower`, scoped invitation/session tables; `domain/onboarding/service.ts` reconstructs saved proposals, confirmations and next question | Persist language, turn/checkpoint, pending typed action and activity state without replacing existing sessions or creating another case |
| M2.02/03/05 conversation | `onboarding/plan.ts`, `definitions.ts`, `voice.ts`; reviewed document prefill; PAN-led borrower profile; bounded OpenAI audio transcription and transcript correction | Streaming conversational turns, typed date/review/confirmation actions, opaque version-bound actions and evidence-grounded Hindi amount/purpose proposals |
| M2.06/07 assistance/status | borrower help requests and manual tasks; borrower-safe review receipt; analyst meeting schedule | Callback/visit preference, admin assignment to field role, overlap protection, safe borrower scheduling status |
| M2.08 reminders | Existing durable auth/email delivery and suppression gates | Activity episodes, consent recheck, one reminder/episode and two/week cap; no autonomous dialing |
| M3.01/02/08 meetings | `merchant_meetings`, captures, entries, followups; assigned analyst guards; provider-authenticated WebRTC sideband; explicit retention consent; immutable human-entered facts | Assigned FIELD_EXECUTIVE access and briefing; consent intervals, ordered reconnect cursor and lifecycle/report mapping; preserve analyst authority |
| M3.03 suggestions | `domain/meetings/questions.ts` deterministic questions from missing fields/document issues/findings | Transcript-driven evidenced proposals and material conflicts, debounce/stale cursor fencing, asked/dismissed/superseded lifecycle |
| M3.04 private output | Existing Read question aloud uses browser speech synthesis | This is NOT verified private routing. Require route selection plus neutral playback confirmation, loss/background stop; otherwise disable private audio and use screen fallback |
| M3.05/06/07 visit evidence/report | Private PDF storage and borrower optional GPS exist | Visit-scoped photo/GPS consent, image validation/scan/EXIF handling, vision observations, immutable draft/edit/publish reports; borrower GPS is not visit evidence |
| M7.01–05 policies | Immutable seeded policy, five-field/five-rule Zod schema, Decimal evaluator, per-analysis evaluations | Stable lender/product identity, draft/review/publish/effectivity, typed registry, additional rule types, partial evaluation and product-scoped recompute |
| M7.06–08 matching | Single hard-rule PASS/FAIL/UNKNOWN result | Deterministic comparable cost/ranking, reviewed deviation evidence, deduplicated entity/type/period requirements |
| M7.09 / M8 bridge | Snapshot-bound credit/CAM approval and send, exact PDF hash, consent, recipient, idempotency and UNKNOWN_DELIVERY handling | Independent lender cases, lender-specific manifest/consent/current pointers and approvals; reuse controlled renderer |

Important migration hazards established from code:

- `domain/policy/store.ts` selects the globally newest policy with `ORDER BY version DESC,published_at DESC LIMIT 1`. Inserting lender B into that legacy path would silently change lender A behavior. Introduce product-scoped selection before enabling B.
- `evaluations.analysis_id` is required and uniqueness is `(analysis_id, policy_id)`. Preliminary evaluation must explicitly accommodate missing analysis and hash selected facts/documents/effective context.
- `submissions.application_id` has partial unique index `one_active_submission_per_case`; current CAM/analysis pointers and workflow state are application-wide. Two sends require deliberate per-lender constraints and backward-compatible legacy mapping, not just another policy row.
- Evidence uses `source_kind/source_id/source_hash/locator` with a case-scoped document FK. Inspect existing SQL checks/triggers as well as Prisma before extending interaction/visit/photo provenance; preserve exact source and case validation.
- StaffRole contains ADMIN and ANALYST only. `domain/analyst/access.ts` explicitly restricts assigned mutations to ANALYST. Do not give FIELD_EXECUTIVE analyst powers or rely on client role values.
- Existing borrower voice normalization handles numeric amounts and a limited Hindi option map. It does not prove that “tees lakh stock ke liye” becomes two safely confirmed structured proposals.

## Providers and device evidence

Existing adapters use OpenAI for extraction/CAM, borrower file transcription and meeting WebRTC/sideband; Resend is the existing email adapter. Reuse these adapters and server-only environment configuration. `node scripts/live-preflight.mjs --vs01-live` at 2026-12-08T10:39:28Z returned READY_FOR_OPERATOR_SMOKE with all ten configuration-presence checks true. No credential values were printed. Presence is not provider health or live acceptance.

Earlier `docs/ANALYST_WORKSPACE.md` records synthetic WebRTC/sideband smokes (~6.8s/~7.7s), explicitly without a real microphone. These are historical observations, not a fresh latency benchmark. The target browser/OS/headset is requested from the operator. Pending spike: explicit mic/retention consent; real Hindi and English/code-switch turns; review amount/purpose before confirmation; stop/revoke/reconnect; neutral private-route test or verified unsupported screen fallback. Record sample count and p50/p95, without claiming a target from synthetic tests. Do not record a participant without permission or infer earphone privacy from Bluetooth connection.

## Migration and rollout plan for T01 onward

1. Before any schema rollout, take a private Postgres backup and matching private object-store snapshot; verify restore to a disposable database. Record counts and hashes of facts, selections, policies/evaluations, approvals, CAMs, submissions and provider IDs. Keep all backup contents outside Git.
2. Add schema and flags disabled by default: DIY_VOICE, FIELD_COPILOT, LENDER_V2, REMINDER_EMAIL. Reuse existing messages/help/meetings rather than build parallel systems. Review SQL immutability/consent triggers with each additive change.
3. Backfill stable Bank A/product/lender-case references idempotently. Preserve policy IDs/content hashes and sent artifacts, recipients, consent, timestamps and provider IDs. Do not recompute or resend legacy submissions. No new consent inferred from historical generic consent.
4. Dry-run on restored data, compare counts/hashes, run flags-off legacy suite and scoped flags-on tests. Test cross-case and field-role denial, stale material conflicts and invalidation, draft-policy isolation, both send paths and ambiguous delivery.
5. Roll out in the pack's dependency order and merge gates, with reviewed desktop/mobile screenshots. Enable each capability only after its tests and consent/device prerequisites pass. Preserve current case and its pending CAM approval/send as user actions.
6. Roll back by disabling flags and serving legacy routes; retain additive tables/history. Do not use destructive down migrations or reset cases. If data repair is required, prepare a separately reviewed migration and backup first.

## Verification

Release 02 `python3 fixtures/verify.py` passed: five policy scenarios, costs A INR 237123.29 and B INR 251712.33, scores A 91.50/B 97.97, ranking B then A. This validates fixture arithmetic only, not runtime implementation.

Initial legacy run `.private/release/2026-12-08T10-39-07.440Z/report.json`: fixture and typecheck passed; build failed because ChatGPT's bundled Node could not load the native SWC binary under macOS Team-ID validation. Retrying with the Node 24.23.0 runtime already used by the demo service avoids that environment mismatch; no source/dependency workaround is needed.

Fresh regression results and deployment smoke are appended below. Live original acceptance (physical phone, actual mailbox receipt) is distinct from replay; the existing web-demo transport is not physical PSTN proof. Release 02 acceptance D/F/L/X remains planned, not passed.

### Final baseline results

Fresh evidence: `.private/release/2026-12-08T10-40-36.123Z/report.json`.
Using the demo's Node 24.23.0 runtime: fixture, typecheck, build, 66 unit tests,
59 browser tests and diff checks all passed. The browser suite used a disposable
database; existing demo cases were not reset. The Release 02 oracle also passed.
Public `/api/health` returned HTTP 200 with status ok. This checks app/database
readiness, not media or mailbox delivery. No runtime rollout is needed for this
documentation-only change.

Existing baseline borrower desktop and meeting mobile screenshots were visually
reviewed. The mobile meeting full-page capture shows navigation/focus controls
over the notes region; verify viewport/sticky behavior in T02. Do not treat
horizontal-overflow/axe checks alone as visual acceptance.

Next: finish the consenting real Hindi/English microphone and target-device
private-output/fallback spike, then R02-T01 with backup and additive migrations.
T00 remains partial and Release 02 is not implemented.
