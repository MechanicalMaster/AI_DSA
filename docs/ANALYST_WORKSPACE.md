# Analyst work queue and merchant meetings

7 December 2026. Explicit user scope amendment: implement the analyst workflow improvements and the merchant-meeting features proposed in this chat. This authorizes scheduling, meeting notes, follow-up tasks, consented live transcription and suggested questions. Master BRD stays unchanged; no photos/GPS, calendar integration, automated outreach, lending decisions or sanction functionality.

## Stage 1 — extraction and work queue

Persist safe validation reason codes for model attempts, show the last attempt and current worker status, and acknowledge queued/rejected retries. Preserve identity/source validation. A failed file must never suggest reviewing nonexistent facts. Add an analyst work queue for assigned cases, blocked/processing documents, review-ready cases and borrower/manual tasks. Admin may inspect the workspace, but underwriting decisions remain assigned-analyst actions.

Acceptance: actual model/source failures have fixed codes without raw response/exception logs; polling reflects job progress; duplicate retry commands queue once; wrong-role/case and stale-version writes fail; historical unknown errors are explicitly unknown. Assigned-only dashboard separates processing, blockers and work ready for review. Existing regression tests pass before stage 2.

## Stage 2 — merchant meetings

Persist scheduled start/end/timezone, location or meeting link, purpose, assigned analyst, status and an append-only event history. Scheduling/rescheduling/cancellation are internal records; no invitation, booking or external calendar/email is claimed. Only the assigned analyst controls meeting notes, recording, follow-ups and fact confirmation. Admin can view case-bound meeting records.

Meeting notes and follow-ups persist with author/time and immutable history. Follow-ups can be completed/reopened explicitly. A meeting can be scheduled, started, completed or cancelled; concurrent edits use a version and command deduplication. Submitted applications keep their sent snapshots.

Consented browser microphone transcription uses provider-authenticated live events, with visible recording/connection state and explicit stop/pause. No raw audio retained. Transcript retention is opt-in and revocable prospectively; no recording starts implicitly. Session expiry, analyst reassignment, navigation, stop and timeout terminate capture and server retention. English/Hindi supported. Replay never impersonates a live provider.

Suggested questions use pending facts, document issues and credit findings. They are advisory and do not automatically speak, contact the merchant, mutate facts or make credit claims. Analyst can ask a question aloud using device speech or read it. Transcript/notes are untrusted evidence. Meeting-derived facts must be explicitly entered/reviewed by the assigned analyst with an exact note/transcript source, unit, period and reason; immutable declared facts remain distinct from reviewed document selections. Existing identity, financial, discrepancy and approval gates cannot be bypassed by conversation.

Acceptance: tenant/case/assigned-role isolation; immutable note/transcript/history; bounded metadata and transcription sessions; explicit consent and revocation; deduplicated authenticated transcript events and no browser-forged provider evidence; no raw audio/credentials in storage or logs; stale/cancelled/completed sessions reject data; microphone release on stop/navigation; deterministic question suggestions and human-only fact writes; responsive meeting/queue screens with working controls; all existing regression and new integration/browser tests pass. Live provider checks use synthetic speech only and are reported separately from replay.

## Technical decisions

Use the existing Next/Postgres monolith and immutable workflow events, with additive case-scoped meeting tables. Scheduling is an internal appointment ledger displayed in Asia/Kolkata; an external calendar integration is not implied. Notes and transcript entries are append-only; corrections are additional entries. Existing document selection and credit gates remain authoritative.

Live transcription uses a transcription-only OpenAI WebRTC call with the configured `VOICE_TRANSCRIBE_MODEL` (default `gpt-4o-mini-transcribe`). The app server exchanges SDP with its server-only key; the worker attaches a provider-authenticated sideband WebSocket and is the only writer of provider transcript entries. No provider credential or authoritative transcript-ingestion API is exposed to the browser. Audio travels from the consenting browser to OpenAI and is not retained by CreditOS. Analyst-authenticated heartbeats, controller leases, a 15-minute capture limit, consent and case assignment fence retention. Pause ends a capture; resume requires a new explicit capture/consent action. Device speech can read an analyst-selected suggested question; no autonomous spoken interview or credit advice is generated.

On 7 December, a standalone synthetic/no-microphone WebRTC capability probe received HTTP 201 and a valid transcription-only SDP answer with `gpt-4o-mini-transcribe`. This establishes session setup support only; end-to-end streamed transcription is verified separately below.

Stage 1 verification: fixture verifier, TypeScript, production build, 58 unit tests, 45 browser/integration tests and diff checks passed. Evidence: `.private/release/2026-12-07T14-02-02.375Z/report.json`. The new browser coverage verifies safe ENTITY_MISMATCH diagnostics, zero invalid facts, assigned-only queue access, idempotent retries, queued feedback and existing upload quarantine behaviour.

The finalized synthetic streaming smoke succeeded with a real WebRTC audio stream and provider-authenticated sideband transcript (`gpt-4o-mini-transcribe`, about 6.8 seconds from setup through final text). No real microphone was used. A very short one-word stream needed explicit audio-turn commit, so the meeting UI includes Finish spoken answer as a fallback alongside normal provider VAD. Empty-buffer commit races do not disconnect the capture. Live drafts are not authoritative evidence; only finalized sideband entries are retained. Stop/pause discard an unfinished draft and revoke future retention immediately.

Analyst sign-in now opens `/analyst` directly. Account and sign-out remain under Account; Admin keeps the existing staff home. Meeting scheduling and capture are assigned-analyst actions, with Admin viewing history. Meeting facts are restricted to the existing eight CURRENT business fields and their existing units; no conversation value can replace a reviewed financial statement or resolve a credit finding without its original evidence gates.

## Final verification

Stage 2: fixture verification, TypeScript, production build, 62 unit tests, 48 browser/integration tests and diff checks passed. Evidence: `.private/release/2026-12-07T14-32-55.376Z/report.json`. Coverage includes analyst sign-in landing, automatic fact-list refresh after extraction, scheduling/rescheduling/status transitions, immutable notes, task completion, sourced human fact confirmation, role/case isolation, transcript deduplication and database consent guards, prospective stop, expiry/reassignment, mobile/desktop overflow and accessibility. Mobile and desktop meeting screens were visually inspected.

An additional disposable-database live smoke used the real worker, real WebRTC synthetic speech and provider-authenticated sideband: one correct transcript entry was persisted, zero facts were created automatically, and explicit stop set STOPPED with further retention disabled (about 7.7 seconds for the integration flow). The temporary database was dropped. No real microphone, merchant information, external meeting invitation or live email was used.
