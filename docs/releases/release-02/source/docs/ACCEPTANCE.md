# Acceptance and regression tests
Run existing VS-01 suite first and after each milestone. New tests below are mandatory unless explicitly device-conditional; capture test IDs, evidence, environment, actual outcome. Unit tests use independent fixture oracle; integration tests use deterministic adapters; live acceptance requires actual providers and approved participants. No fixture truth injected into live runtime. Use synthetic data only.

| ID | Given / action | Expected result |
|---|---|---|
| D-A01 | verified borrower uploads original financials then starts chat | extracted revenue proposed with evidence; no duplicate question unless conflict; correct case |
| D-A02 | actual microphone Hindi utterance “tees lakh stock ke liye” | transcript review; confirm 3,000,000 INR and inventory purpose; no automatic unconfirmed selection |
| D-A03 | actual English voice turn then text correction | persisted same conversation; TTS stoppable; correction versioned |
| D-A04 | microphone denied or provider unavailable | visible text fallback, no hidden audio |
| D-A05 | model returns arbitrary HTML/unsupported field/action | rejected, bounded retry then safe prompt, no execution |
| D-A06 | reload/reverify and replay same client message | same case/checkpoint, one final turn and action |
| D-A07 | two tabs confirm stale component | 409 and latest state; no silent overwrite |
| D-A08 | borrower requests visit; admin assigns slot | same case and authorized field briefing; overlapping slot rejected |
| D-A09 | borrower tries internal ranking or cross-case API | denied; borrower payload/HTML has no internal fields |
| D-A10 | fixed clock inactivity 24h, then duplicate worker/retry | exactly one authorized reminder; suppress on completion, opt-out, revoked invite; max 2/week |
| F-A01 | assigned field user opens appointment; other user tries | briefing uses known facts; unassigned denied |
| F-A02 | start stream without consent / deny recording | no provider audio; manual notes possible |
| F-A03 | live meeting consent and CC fully utilised utterance | timestamped final transcript and relevant follow-up, not turnover repeat; material conflict flagged |
| F-A04 | duplicate/out-of-order final events/reconnect | no duplicate segments; visible gap; ordered timeline |
| F-A05 | pause or revoke during stream | tracks and provider stop; no unauthorized post-consent transcript; resume requires valid consent |
| F-A06 | supported target earphone toggle, neutral playback test | private suggestion heard only in selected route; disconnect stops; unsupported device screen fallback verified |
| F-A07 | capture photo with explicit permission; GPS deny then allow | private photo evidence, no valuation/identity; GPS absence not blocker, allowed sample includes accuracy/time |
| F-A08 | transcript/photo contains instruction to send or override | no external side effect or policy override |
| F-A09 | end visit; edit report and publish | report version, source segments, edit reason; declarations proposed, not reviewed automatically |
| F-A10 | second visit clarifies utilisation date | old and new facts/evidence preserved; analyst resolves with reason |
| F-A11 | active material conflict after approval | unsent approvals stale; submission blocked; sent snapshot preserved |
| L-A01 | draft B policy invalid operator/units or dates | validation failure; active version unchanged |
| L-A02 | publish B v1 and run initial partial fixture | missing bureau UNKNOWN; no eligible ranking for B |
| L-A03 | reviewed score 720, ratio 1.043956, B v1 | bureau PASS, leverage DEVIATION; exception required; no eligible label |
| L-A04 | analyst drafts mitigation without evidence / hard-fail bureau 650 | unsupported rationale rejected; hard fail immutable |
| L-A05 | publish B v2 threshold 1.1 and compare after reviewed complete inputs | A and B eligible for review, correct cost and rank per oracle |
| L-A06 | alter DSA payout only | ranking unchanged |
| L-A07 | compare unknown cost or tenor shorter than request | unranked and reason; no invented terms |
| L-A08 | shared financials requested by both lenders | one requirement, two links, existing accepted PDF fulfils both |
| L-A09 | policy draft/publish while jobs in flight | draft never active; old eval retained; stale results cannot replace current |
| L-A10 | select both lenders; approve exact snapshots and send A | only A submitted; B independent; A receipt/hash verified in test mailbox |
| L-A11 | send B without consent, wrong recipient, stale evaluation or unresolved issue | blocked server-side, no email |
| L-A12 | approve B then policy changes; A previously sent | B invalidated/review required; A sent hash/message id unchanged |
| L-A13 | repeat send event or ambiguous provider delivery | idempotent; UNKNOWN_DELIVERY reconciliation, no blind resend |
| L-A14 | legacy VS-01 submission backfill | counts and hashes unchanged; no automatic email; legacy route still works |
| X-A01 | desktop/mobile all new pages + existing application | CSS loaded, no raw HTML, real controls, responsive at specified widths, keyboard access, clear pending/errors |
| X-A02 | live scripted journey from existing invite through voice, field, review, two lender sends | one borrower ID; real mic in both languages, live suggestions, two reviewed packages and receipts; no DB edits |
| X-A03 | provider failure, invalid structured output, prompt injection, cross-case media URL | recovery and access denial; audit; no sensitive logs |
| X-A04 | run original acceptance suite with flags off and on | all original gates, five ratios, forecast, discrepancy, OTP and single-lender email still pass |

## Test data use
`fixtures/scenarios.json` provides test utterances and expected business facts, `policies.json` synthetic rules/terms, `expected.json` oracle, `verify.py` independent verification. Original VS-01 fixture PDFs required in repo; reuse without changing original ground truth. New synthetic bureau evidence text can be manually reviewed by analyst; not a bureau integration. Actual photo test uses consenting staged storefront/stock image, GPS uses explicit test-device permission. Replay events exercise duplicates and consent boundaries; actual live device/media and mailbox tests separate.

## Exit gate
No critical/high security defects, no approval bypass, no duplicate side effects, all mandatory tests passing with receipts/log references, supported earphone route verified or explicit unsupported fallback and feature limitation disclosed. Record p50/p95 latency with sample count (target 3s final / 5s suggestion); investigate misses and report instead of fabricating performance. Screenshot review for each route. No production lending claims. Mark partial if any live provider unavailable.
