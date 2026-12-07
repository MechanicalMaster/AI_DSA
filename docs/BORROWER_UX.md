# Borrower onboarding refresh

7 December 2026. Explicit scope extension: borrower voice input and an explicit borrower-to-analyst handoff. No underwriting, lender, approval or sanction changes.

Manual answers use one Save and continue action. The server atomically preserves a proposal and confirmation. Extracted values retain source confirmation. Confirmed fields can be edited by text or voice before handoff, with immutable revisions and optimistic version checks. Category remains open text with common suggestions and Other, so uncommon businesses and existing declarations remain supported. Constitution/purpose retain existing controlled options; years and money use numeric controls; GSTIN remains independent text.

Voice is a guided question-by-question browser conversation: read the question using available device English/Hindi speech, record one answer with explicit audio/transcription consent, transcribe using OpenAI, review/edit, then explicitly save. No raw audio is stored, no automatic fact writes, no credit advice or OTP collection, and text remains usable if audio/voice is unavailable. Short bounded uploads, case/session checks before and after provider work, per-case rate limits, request deduplication and a server-only key apply. Voice attempts retain consent/metadata only; transcript is persisted only when borrower saves the answer. This does not repurpose the lead qualification call or claim continuous Realtime conversation.

Handoff requires eight current confirmations and all current documents READY/PARSED with all three required types present. It atomically changes COLLECTING/ONBOARDING to ASSESSING, creates an analyst manual task and appends a receipt event. It is not credit approval. Existing parsed facts still require analyst selections and review. No reset or rewriting of historical declarations/documents.

## Screen acceptance

- At 390px and desktop: no horizontal page overflow, readable labels/INR amounts, touch-friendly actions, status feedback near the current action.
- Next action appears above questions; information, documents and review are distinct steps.
- One typed save produces one immutable declaration, supports idempotent retry, denies stale/foreign-case writes; document-prefill confirmation remains separate.
- Completed answers collapse into an editable summary, monthly banking tables are expandable, and all amounts retain exact INR formatting. Completed answers show human labels and can be corrected before handoff. Corrections preserve history; outstanding cannot exceed limit.
- Document checklist uses friendly names and per-file states. Scanner infrastructure failures ask no borrower replacement and show processing delay; rejected/invalid documents remain blocked.
- Review requires explicit borrower attestation, server-checked complete documents/answers, durable receipt and analyst task. Awaiting-review screen explains resume/help and offers no fake approval or further upload.
- Voice requires consent and microphone permission, supports English/Hindi, stops on navigation/timeout, offers transcript correction, and never auto-saves. Provider failure, unsupported browser and expired session leave text available.
- Existing regression suite plus handoff, direct-save, correction, voice authorization/limits and mobile checks pass before restarting demo.

## Local scan recovery

The local Mac now uses `/opt/homebrew/bin/clamscan` with signed databases under `/opt/homebrew/var/lib/clamav`. Its absolute path is set in the private `.env`. A user LaunchAgent checks signatures every six hours; no antivirus daemon or root service is needed. Neither the local environment, signatures, audio smoke files nor LaunchAgent credentials are tracked in Git.

Staff case Documents now has Retry security checks for current files whose inspection exhausted due to unavailable infrastructure. This resets only their failed inspection job and re-quarantines the same immutable file; a case-scoped audit event records the retry. It cannot release rejected/malicious PDFs or bypass scanning. Borrowers receive friendly progress states, while staff retain the technical issue and document reference.

## Verification

Final replay regression on 7 December 2026: fixture verifier, TypeScript, production build, 57 unit tests, 44 browser/integration tests and diff checks all passed. Evidence: `.private/release/2026-12-07T11-31-14.904Z/report.json`. Coverage includes atomic/idempotent saves, immutable corrections, stale/foreign-case rejection, handoff prerequisites/attestation/receipt/task/resume, microphone consent and explicit save, transcription deduplication/rate limits, expired sessions, inspection recovery, existing underwriting flows, mobile overflow and accessibility. Completed and initial mobile screens were visually inspected; the existing responsive suite checks 360px/390px/768px and enlarged text.

Live OpenAI speech recognition using a locally generated synthetic word recording returned the expected answer with the configured `gpt-4o-mini-transcribe` model in about 1.5 seconds. No real microphone conversation or continuous Realtime borrower call is claimed by this check. A real ClamAV scan passed the synthetic fixture; three existing synthetic uploads were re-quarantined and passed real inspection. Existing identity/source validation remains enforced. One non-identified-as-synthetic upload was locally scanned and given an audited operator hold before external processing, per AGENTS.md; it was not sent to the model. No invitation/email, case reset or approval was performed for these checks.
