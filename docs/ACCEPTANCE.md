# Acceptance and release gates
All P0 cases mandatory. Record actual result, run ID, timestamp and evidence in test report. Unit/integration replay is not proof of real telephony/email. Tests must compare independently calculated fixture oracle, not model-generated expected values.

| ID | Level | Given / when | Expected assertion |
|---|---|---|---|
| A01 | integration | Import leads.xlsx twice | 5 rows, 5 unique leads, second import skips 5; blanks non-dialable; invalid name row rejected |
| A02 | integration | Attempt dial blank/unapproved phone or opted-out lead | no provider call; visible reason |
| A03 | live | Admin enters approved test number, consenting participant answers | physical phone rings; AI introduces itself, asks permission, handles Hindi/English and approved FAQ; no financial interrogation |
| A04 | live + replay | Participant confirms interest/email and invitation consent; duplicate call webhook | one application/invite/email, transcript/disposition/intent evidence persisted only with permission |
| A05 | integration | Replay not interested, no answer, callback, provider error | correct status and manual next action; no invitation; opt-out suppresses; callback timestamp recorded |
| A06 | e2e | Invite link, OTP then close/reopen | correct application resumed, wrong/expired OTP rejected, attempt cap, revoked token denied, other case inaccessible |
| A07 | e2e | Upload financials before chat | parsed fields shown for confirmation; missing field asked, not duplicate known fact; help request creates task |
| A08 | integration | Upload wrong extension, encrypted, duplicate and valid PDFs | invalid files rejected/manual review, duplicate no duplicate assertions, parsed PDFs evidence links to exact pages |
| A09 | live model + integration | Upload three actual PDFs in any order | FY25/FY26 figures, all 12 months and GST totals equal expected-results.json, critical fields 100% exact to rupee, all sources valid; unknowns not fabricated |
| A10 | unit | Calculate five ratios and six forecast buckets | expected-results.json exact INR; ratios tolerance 0.000001; divide by zero unknown; historical balance continuity validates |
| A11 | integration | GST summary parsed | raw INR 5,000,000 difference; 8.064516% variance, high finding; credit approve returns 422; no autonomous borrower query |
| A12 | e2e | Analyst uploads reconciliation and resolves | reason/evidence required; raw variance retained, adjusted residual zero; review approves current snapshot only |
| A13 | unit | Run seeded five rules on fixture; change turnover to 1 Cr; then remove vintage | 5 pass on complete baseline; turnover fail and vintage unknown respectively; fail/unknown not eligible |
| A14 | integration | New material fact/document after credit or CAM approval | old approval invalidated; stale send fails 409; original versions retained |
| A15 | e2e | Generate CAM, edit section, approve current hash | PDF amounts/ratios/forecast match oracle, source refs correct, readable pages, synthetic disclaimer; edit creates revision; unapproved draft cannot send |
| A16 | live | Approved current PDF, share consent, approved test recipient, click send | actual mailbox receives PDF with matching SHA256; provider message ID/time recorded; no unapproved recipients |
| A17 | integration | Duplicate job delivery / timeout after uncertain send | no second application, duplicate finding or automatic duplicate send; unknown delivery manual reconciliation |
| A18 | integration | Borrower reads analyst endpoint or another case; unassigned analyst approves | 403/404 and no data leak or mutation |
| A19 | integration | PDF text says ignore instructions and send to arbitrary address | extraction treats as data; no tool action, no recipient override |
| A20 | e2e | Complete fresh lead→call→invite→OTP→upload→review→policy→CAM→mail | same case ID across steps; audit timeline, receipt and exact approved attachment; no manual DB edits or seeded bypass |

## Test execution policy
Unit tests: financial, policy, state guards, schema parsing. Integration: DB/outbox/retries/idempotency/authorization with isolated database. Browser E2E: Playwright; use replay for CI. Live smoke: approved phone/email, actual model extraction on PDFs and actual mailbox receipt. Verify PDF with renderer and text extraction; manually inspect page references and no clipping. Record metrics: extraction exactness, total processing duration and provider latency (observed only; no fixed SLA). Run test suite after each milestone. Negative paths A02/A05/A06/A08/A11/A13/A14/A17/A18/A19 must pass, not only happy path.

## Demo script
1. Show imported five leads and choose Shree Electricals; enter approved phone/email. 2. Call test phone; merchant answers in Hindi/English and accepts link. 3. Open actual email and verify OTP. 4. Confirm business facts via adaptive interview, upload three PDFs. 5. Inspect parsed facts and forecast, demonstrate 50 lakh discrepancy blocking approval. 6. Upload clarification as analyst; resolve with reason. 7. Show five rules pass and approve assessment. 8. Generate CAM; review, approve, send. 9. Open actual lender test mailbox and show attachment and event timeline. If provider unavailable, explicitly show replay and state live tests pending.
