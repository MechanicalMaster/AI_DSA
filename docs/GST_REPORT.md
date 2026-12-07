# GST report extension

User-authorized VS-01 amendment, 7 December 2026. The master BRD is unchanged.

## Report and data boundary

The sample `fixtures/shree-electricals/gst-summary.pdf` is an independently authored, 18-page fictional report. It follows the supplied reference's section structure: comparison, Entity Profile, returns, annual/monthly sales and purchases, suppliers, customers, state/category/HSN breakdowns, tax/ITC and definitions. It contains no real source-report data or provider branding. The reference's supplier-wise page was unpopulated; the synthetic report intentionally provides complete ranked tables.

Both FY25 (April 2024–March 2025) and FY26 (April 2025–March 2026) are complete years. Values and ranking use taxable value **excluding GST**, as confirmed by the user. FY26 sales remain 670 lakh versus audited revenue of 620 lakh; the existing reconciliation remains unchanged.

| Underwriting facts | FY25 | FY26 |
|---|---:|---:|
| GST sales | 540 lakh | 670 lakh |
| GST purchases | 440 lakh | 510 lakh |
| Supplier rank 1 | Demo Copper Works, 120 lakh | Demo Switchgear Supply, 160 lakh |
| Supplier rank 2 | Demo Switchgear Supply, 100 lakh | Demo Copper Works, 130 lakh |
| Supplier rank 3 | Demo Cable Industries, 80 lakh | Demo Cable Industries, 90 lakh |

Only 24 extracted assertions are persisted per report: two source identity values; sales and purchases per year; name, GSTIN and purchase amount for three suppliers per year. Existing immutable facts/evidence tables provide period, INR-decimal normalization, source page, quote and model provenance. Analysis input schema version 2 also binds the independent GSTIN declaration revision into the snapshot hash. No database migration is needed. `gst_total` retains its existing meaning (annual GST sales) and FY26 reconciliation contract. Additional monthly/customer/tax/compliance data stays in the private source PDF and page text, not underwriting facts. Existing historical one-page uploads/facts are retained, not rewritten.

## Independent identity

- Borrowers enter and explicitly confirm **Business GSTIN** as the eighth onboarding field. It is never prefilled from GST extraction.
- Admins or the assigned analyst can confirm a GSTIN in **Application overview → Borrower identity**, with an independent confirmation source. The form explicitly requires confirmation independently of the uploaded GST report. This creates a separately attributed, immutable declaration and audit event.
- Staff identity edits require the current application version and a pre-approval review state; submitted/approved cases are not silently changed.
- Extraction requires the Entity Profile **Trade Name** to match the application borrower name (case/whitespace normalized), and that page's GSTIN to match the latest separately confirmed declaration. Legal proprietor name is not substituted for trade name. This is an application-to-document comparison, not an external tax-registration verification.
- Missing/mismatched identity causes manual review with no extracted facts written. After confirming the profile, use the existing **Retry extraction** action. The worker rechecks identity under the application lock before persisting results.
- Current identity is rechecked at credit/CAM gates, including previously parsed or legacy documents. A legacy report without Entity Profile evidence must be replaced; changing the confirmation cannot make a mismatched report pass.

## Validation and acceptance

1. The fixture has 18 readable pages, two annual periods and 24 monthly sales/purchase pairs. Supplier populations sum to annual purchases, and the top supplier changes between years.
2. PDF processing persists all source pages privately, but exactly 24 extracted underwriting assertions. No monthly GST, fourth supplier, customer or tax facts are accepted.
3. Searchable GST reports send the full local parser page text to the model, avoiding a second PDF table reading order. Every value must be supported by an exact page quote and correct source unit. Annual sales/purchase labels and taxable basis must be explicit. Individually supported cell citations are expanded to a full row only after the server verifies name, GSTIN, amount and explicit source rank within that same row; unsupported values or cross-row citations are never repaired. Supplier fields must share one source row, with source ranks 1–3 in descending amount order and distinct GSTINs. Reports without explicit supplier ranks or with ambiguous/partial years require manual review rather than inferred completion.
4. Missing GSTIN, mismatched borrower/name/GSTIN, wrong profile page, swapped rankings, invented amounts and malformed units fail validation. Document processing retries once before manual review; no partial underwriting writes.
5. Identity confirmation is case scoped, role checked, version checked and idempotent. Borrower and staff confirmation provenance stays separate from model extraction. A subsequent GSTIN change blocks the old report.
6. Existing FY26 discrepancy, analysis, lender policy, human approval, CAM, submission, onboarding, email and voice regressions must continue to pass.

Generate only this PDF and its test oracle with `python generate_gst.py` from the fixture directory (ReportLab required). `generate.py` delegates to it during complete fixture generation. `verify.py` remains standard-library-only. Both expected-results files are test-only and never runtime model input. Real source reports must not be uploaded as synthetic demo fixtures.

Live model exactness is a separate check from replay/injected-adapter regression; record its observed result explicitly.

## Observed live check

On 7 December 2026, a standalone Responses API check using the configured `gpt-4.1-mini` model validated all 24 underwriting fields from the complete 18-page synthetic PDF in the normal two-attempt limit (23.9 seconds total). Earlier checks correctly rejected unsupported visual-order quotations and malformed decimal values; the final adapter uses exact parser text for this report format and validates cell evidence against its ranked source row. This check uploaded only the fictional replacement fixture, not the reference report, and wrote no application/database records. It establishes this fixture's observed extraction result, not accuracy for arbitrary GST formats or external GSTIN registration verification.

## Regression evidence

`MODE=replay VOICE_MODE=replay pnpm release:check` passed fixture verification, TypeScript checks, the production build, all 44 unit tests, all 38 browser regressions and `git diff --check`. Evidence: `.private/release/2026-12-07T04-33-33.651Z/report.json`. All database regression work used isolated disposable databases. The primary demo database was not reset or backfilled. Every generated PDF page was rendered and visually inspected; the independent-confirmation staff form was also inspected from its browser screenshot. Existing historical uploaded documents remain immutable; use a replacement upload for the new sample rather than expecting an old parsed file to change.
