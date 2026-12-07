# Connected borrower profile and review intake

7 December 2026. User-authorized scope: replace the numbered borrower interview with a mobile-first, connected profile using explicitly synthetic PAN/GST/registration/person lookups; optional browser location; document intake and reviewer/callback handoff before processing completes. Master BRD and credit-approval gates remain unchanged.

## Flow and data boundaries

PAN number → lookup identity → choose linked GST registration and firm trade name → constitution-specific registration/partners → business location/address → funding needs → documents → reviewer handoff. One profile review/save, not a second confirmation after every answer. Personal PAN-holder name and firm trade name are separate. Company CIN, LLP LLPIN, and registered partnership's Registrar-of-Firms reference are distinct. PAN holder character alone does not distinguish firm versus LLP, establish proprietorship, or encode name/DOB: those details come from the labelled demo lookup record. Unknown PANs never fabricate results. No live identity or reverse-geocoding provider is represented as connected.

Store case-scoped immutable profile revisions with lookup source/version and borrower affirmation, retaining personal and business identities separately. The selected trade name becomes this application's business display/source-matching name, without renaming other applications of the same person. Registration choices and person details are verified server-side against the synthetic directory. Existing declared facts remain separate from analyst-reviewed document selections. Historical uploaded PDFs and declarations are never rewritten.

Browser geolocation is requested only after a user action and explicit permission. Coordinates are sent only to this app and are not sent to an external geocoder or LLM. Address suggestions are labelled synthetic and editable; capture does not verify ownership or the firm's physical presence. Permission denial/unavailability falls back to a manual address and PIN.

## Review versus approval

Pending/quarantined/extraction-review documents do not prevent requesting a reviewer/callback. Document intake slots capture the borrower's intended type without trusting that as the extracted type. Show explicit, sourced entity/GSTIN mismatch and insufficient bank coverage to borrowers; keep technical/model/evidence failures as team-review statuses. Minimum six consecutive complete bank months is an intake check only: the existing twelve-month forecasting/credit prerequisites are unchanged.

A complete profile can request review while processing continues. A callback path also accepts missing documents or explicit issues, records them for the reviewer and never claims the application is approved/verified. Preserve submission receipts, callback preferences and an analyst task. Borrowers can correct profile/documents during pre-approval review; approved/submitted/HOLD/REJECTED states remain guarded. New evidence still invalidates financial/approval snapshots through existing gates.

## Screen acceptance

- 360px, 390px and desktop: no horizontal overflow, readable input sizes, touch-friendly controls, connected identity/business/people/location cards; no fixed question count.
- Clearly labelled sample PAN choices cover proprietor, partnership, registered partnership, LLP and company; fake lookup results never claim government verification.
- Multiple GST registrations use a dropdown; selected GSTIN contains the same PAN; firm name is checked against that selected registration, separately from proprietor's personal name.
- Registration identifiers appear only where applicable; partners' PAN lookups fill synthetic name and DOB; duplicate/non-person/unknown partner PANs fail.
- Saved steps resume after browser close and reauthentication; profile revisions and case ownership are enforced server-side; stale/idempotent writes are tested.
- Location granted, denied, unavailable and manual-address paths work; synthetic address suggestions and actual browser coordinates are distinguished.
- Funding fields are grouped, preserve decimal money and unknowns, and use existing declared-fact/evidence rules. Existing voice input remains available for funding questions.
- Uploads retain quarantine/scanning; explicit identity/coverage issues are actionable; corrected replacements preserve originals. Six-month intake sufficiency never silently changes underwriting calculations.
- Reviewer/callback requests succeed while processing is pending, retain a receipt and appear in the analyst queue. They never bypass credit/CAM approval or falsely mark documents verified.
- Existing regression checks and new profile/intake/mobile/accessibility tests pass before demo restart. No real PAN, identity API, external geocoder, unsolicited email or calendar booking is used.

## Demo and rollout

Start with PAN `ZZZPS0001D`, choose Maharashtra GSTIN `27ZZZPS0001D1Z5`, and save the Shree Electricals profile. The other sample buttons cover partnership, registered partnership, LLP and private company. Partner examples are listed in the partner dropdown. These values are fictional and restricted to the explicit synthetic directory; no external KYC call is made. PAN number entry is the initial demo input, not PAN-photo OCR. Browser microphone input remains available for the requested funding amount with explicit consent and review before saving.

Saved business/funding sections collapse into editable summaries. Existing declarations, original borrower personal name and uploaded PDF bytes are retained. Older sessions resume through the same invitation/OTP; old records do not acquire an invented PAN. The refreshed GST fixture changes only synthetic identity metadata; historical uploaded copies retain their original identity and may need replacement. No identity is automatically backfilled into the running demo case.

Migration `202612070019_borrower_profile` is additive. Application trade name is scoped per case; immutable revisions carry the source-directory version and borrower affirmation. A changed identity is rechecked at extraction commit under the application lock, and reviewed facts from another business are excluded from analysis inputs for the new profile. Parsed GST identity is compared with the current selection again at intake/approval. Six-month bank intake issues are separate from the unchanged twelve-month forecast rule. Callback requests become manual tasks with requested contact/time preferences, not scheduled meetings.

Legacy numbered interview APIs remain for compatibility and preserve their original strict submission contract; the new borrower screen uses `flow: PROFILE_V2` for the explicitly authorized pending-document handoff. All routes retain verified case-scoped sessions, same-origin writes, optimistic version checks, bounded profile bodies and immutable evidence/history. No external identity provider, reverse geocoder, real PAN upload or unsolicited message is added.

## Verification — 7 December 2026

`MODE=replay VOICE_MODE=replay PLAYWRIGHT_CHANNEL=chrome pnpm release:check` passed: fixture verifier, TypeScript, production build, 65 unit tests, 56 browser tests and whitespace checks. Private evidence: `.private/release/2026-12-07T17-43-03.954Z/report.json`. Coverage includes all five directory constitutions, identity/partner validation, immutable/stale/cross-case writes, granted/denied location, mobile/zoom/accessibility, voice consent/review, pending handoff/callback, short banking coverage, identity changes during extraction, and the complete lead-to-approved-CAM replay flow. This is regression evidence, not a claim of live government identity or reverse-geocoding integration. GST cover, annual comparison and Entity Profile renders were inspected. Publication credential scan: 340 files, no findings. Migration 19 applied additively to the existing local demo database; no case reset or identity backfill was performed.
