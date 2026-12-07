# Borrower journey and voice demo

## Start and continue

An admin creates a consented invitation, or qualifies a lead by voice and explicitly creates its consented invitation. The borrower opens that private email link, requests an OTP, enters it and gives onboarding consent. Successful verification redirects to `/borrower` on the same public host.

The borrower portal asks for the next missing/unconfirmed business detail and provides the document checklist. Save typed answers once, explicitly confirm document-prefilled values, and upload financial statements, bank statement and GST report. Persisted progress belongs to the same application. Analyst evidence/financial/credit review follows; completing borrower questions does not approve or submit a loan.

## Leave and resume

Confirmed/submitted answers and completed uploads are stored in Postgres/private storage. Closing the tab does not erase them. Typed changes that have not been submitted and an upload interrupted before completion may need to be entered/uploaded again.

Return to `https://predixiondemo.ronaksethiya.com/borrower` in the same browser while the session remains valid. The session has a 30-minute idle limit and a 24-hour absolute limit, and also requires a valid, unrevoked invitation. On a new device/browser, after logout or after expiry, reopen the original invitation and request a fresh OTP. Each OTP expires after ten minutes and is single-use; a new request supersedes the previous code. Reverification resumes the existing application and revokes previous sessions for that invitation.

The invitation expires 72 hours after issue. If expired or revoked, an admin must reissue it from the existing application's Borrower invitation screen. Reissuing changes access credentials and revokes old links/sessions; it retains the case's saved answers/documents. Do not create a duplicate application merely to resume. The public demo still depends on the Mac, app, worker, database and tunnel being online.

## Where to try voice

Sign in as Admin, open **Leads**, select an uninvited lead and find **Web voice demo**. Choose English/Hindi, record prior contact permission, confirm the participant is present and consents to microphone processing, review/approve the script and FAQ, then click **Start web call** and allow the microphone. `VOICE_MODE=live`, the server-only OpenAI key, a configured Realtime model and the running worker activate actual browser audio. It starts only after the explicit button action, not on lead import, email opening or OTP verification.

The call takes place in that browser with its present participant; no telephone rings and no separate borrower voice-join link is implemented. Opted-out leads are suppressed. Invited/converted leads cannot start another qualification call. The conversation asks permission, gauges interest and confirms email/invitation consent; it does not conduct the borrower document interview. An admin then explicitly creates the consented invitation. Existing manually created cases continue their existing borrower journey; a voice demonstration is a separate lead-stage flow.

## Professional transactional emails

New invitation and OTP messages include branded HTML plus a plain-text fallback, clear primary actions, next steps, resume instructions, expiry/security reminders and the synthetic-demo disclaimer. HTML has inline styling and presentation tables, no remote image/font/tracking dependencies, and escaped dynamic values. Credential bodies, scope, consent checks, expiry, encryption at rest, single-recipient binding and provider idempotency are unchanged. Already-received emails cannot be restyled; do not reissue a live borrower's invitation just to preview the template, since that would revoke their session. Rendered previews use dummy credentials and stay under ignored `.private/email-preview/`.

Verification: fixture, typecheck, production build and all 78 regression tests passed (41 unit + 37 browser/integration), including borrower close/reopen resume, OTP expiry/revocation, recipient binding and zero-network replay. Evidence: `.private/release/2026-12-07T04-04-38.792Z/report.json`. Focused template/adapter tests and a production rebuild also passed after shortening the mobile email button label. HTML previews at 390px and 720px were visually reviewed with no horizontal overflow. No test email, new invitation or voice call was initiated to demonstrate the templates.

The GST report extension adds an eighth independently confirmed business field: GSTIN. Enter it from the borrower’s registration record before uploading GST. Staff can also confirm it in Application overview → Borrower identity with a separate confirmation source. A missing or mismatched GSTIN routes the report to manual review; after correction use Retry extraction. See [GST report extension](GST_REPORT.md).


## Borrower screen refresh (7 December)

The portal now groups Business details, Documents and Review & send. Saved answers have human labels and editable immutable revisions before handoff. Document statuses distinguish processing delays from invalid files. After all eight current answers and all three document types finish processing, the borrower attests to the information and clicks Send for analyst review. This creates an ASSESSING handoff and an analyst task/receipt; it does not grant credit approval. Existing case review and approval gates remain unchanged.

Borrower voice is separate from lead qualification: open Talk through your application on the current typed question (or Edit on a saved answer before handoff), select English/Hindi, accept audio-processing consent, Hear question if the device supports speech playback, then Record answer / Stop and transcribe. Review or correct the transcription and click Save and continue. No facts are automatically saved by speech recognition. OpenAI processes a bounded audio recording using VOICE_TRANSCRIBE_MODEL (default gpt-4o-mini-transcribe) and the existing server-only LLM_API_KEY. Device speech voices may vary; typing remains available. No raw audio is retained by CreditOS. This is guided turn-by-turn onboarding, not a continuous lead qualification call. See [borrower UX acceptance and operations](BORROWER_UX.md).
