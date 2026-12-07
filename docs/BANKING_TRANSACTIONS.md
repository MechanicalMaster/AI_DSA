# Transaction-level banking extension

User-authorized document-layer change, 7 December 2026. The underwriting engine, ratio definitions, forecast, reserve/headroom rules, policy and approval requirements remain unchanged. `financial-v1` is retained.

## Statements

The reference was inspected locally for its layout: account/branch details, statement coverage, posted date, narration, cheque/reference number, value date, withdrawals, deposits and signed running balance. It contains 243 pages and is encrypted/restricted, so it is a format reference, not a supported demo upload under the existing 100-page, searchable/unlocked PDF limit. No source account details, transactions, branding or real borrower information were copied into the fixtures or sent to a provider.

- `fixtures/shree-electricals/bank-statement.pdf`: four-page fictional current-account statement, 72 posted transactions, three credits and three debits in each of 12 complete months (April 2025–March 2026).
- `fixtures/shree-electricals/bank-demo-two-months.pdf`: one-page, 12-transaction April–May example for reference and upload demonstration. It yields two monthly totals; it cannot satisfy the existing twelve-month forecast requirement.
- The statement contains paise, distinct references, page continuity and running balances. It intentionally contains no monthly summary for the model to copy.
- Both are independently authored synthetic statements, not HDFC bank documents. Main fixture opening balance is INR 50 lakh and closing balance INR 12 lakh. All twelve monthly totals match the earlier fixture exactly.

Generate with `python fixtures/shree-electricals/generate_bank.py` using ReportLab. Full `generate.py` delegates to this generator. `bank-transactions-expected.json` and `expected-results.json` are test oracles only; production never reads them.

## Processing and data contract

1. Existing private upload, hash, quarantine/scan, ownership, job lease, duplicate-upload and replacement rules apply.
2. The source PDF is parsed locally to page text. For bank tables the model receives exact page text, avoiding competing PDF table reading orders. Multi-page transaction statements are transcribed in source-page batches, at most two model requests concurrently. Header-only context preserves account/period/opening metadata; original page numbers and source order survive merging. All rows are validated together before any write. Prompt version `extract-v3-bank-transactions-batched`, extraction schema version 3.
3. The model transcribes the single account, covered dates, printed opening balance and **every posted row** into `bankStatement`. It copies debit/credit values, signed balances, dates as printed, narration, references, source page/quote and confidence. Indian DD/MM dates are converted to ISO by deterministic code using the printed four-digit coverage years, not by the model. Transaction-level outputs must have `fields=[]`: the model cannot supply authoritative monthly totals.
4. Server validation requires exact page evidence; one positive debit or credit per row; source-date-row count coverage; chronological source order; no reused source spans; declared page-count completeness where present; explicit INR source currency; and exact opening + credit - debit = running balance at every row. Legitimate repeat reference numbers remain separate transactions. Unsupported/missing rows, account mismatches or broken balances retry once, then require manual review. No partial database writes.
5. Decimal arithmetic computes monthly opening, gross credits, gross debits, closing and net movement. Complete covered zero-activity months carry the balance with zero flows. Partial boundary months are shown but excluded from underwriting. Missing coverage is never filled with invented transactions.
6. `bank_statement_extractions` stores the immutable validated statement, rows, monthly aggregates, method (`bank-monthly-v1`), document hash and model-run link. Composite document/case constraints plus a source-validation trigger prevent cross-case/model/hash binding. Replacing a PDF preserves its history and removes its totals from current views.
7. Four `bank_*` facts per complete month are produced through the existing facts/evidence system, in INR. Their value JSON records deterministic derivation, source document and contributing transaction sequence numbers; sourceValue is null because the monthly amount is calculated, not printed. Evidence locators retain source pages and aggregation method. Analyst selection and approval gates remain mandatory.
8. Legacy month-only statement recordings still validate with `bankStatement=null`; old source files/facts are not rewritten. A transaction statement cannot bypass row validation by pretending to be a legacy monthly summary.

## UI and acceptance

- Staff application **Documents** and the verified **borrower portal** show “Monthly bank aggregation” after successful extraction. Refresh the existing document-progress view after the worker completes.
- Each month shows transaction count, opening, credits received, debits paid, net movement, closing and full/partial coverage. Staff have private source-page links; borrower results remain scoped to the verified application.
- Totals are explicitly labelled server-calculated and pending analyst selection. Individual extracted fact rows also identify derived monthly values. The table does not replace source review or add an automatic approval action.
- Credits are gross money received, not sales revenue. Transfers/new borrowing must still be reviewed using the existing cash-basis assumption. There is no new automated transaction categorisation or exclusion policy.
- OD amounts retain their negative signs and are displayed as bank balances. The unchanged engine rejects negative bank cash history for its existing cash forecast; this change does not convert an OD account into cash or implement OD-specific underwriting.
- A twelve-month fixture must reproduce all prior monthly values, forecast balances and the INR 30 lakh funding result. Two-month/partial examples must not produce a fabricated twelve-month forecast.

## Verification

Standard-library `verify.py` checks all 72 transaction balances and compares their twelve monthly sums with the existing oracle. Unit tests exercise exact paise, missing/duplicate rows, unsupported amounts, OD signs, repeated references, partial periods, covered inactive months and separate accounts. Browser tests exercise atomic persistence, idempotent jobs, immutable source records, borrower/staff totals, replacements and no writes after omitted-row validation failure. Full existing regressions and a standalone synthetic live extraction are recorded separately below.

## Observed live extraction

On 7 December 2026, the configured `gpt-4.1-mini` provider transcribed the complete four-page synthetic statement in four requests, at most two concurrent. All 72 rows passed source and running-balance validation; deterministic aggregation matched all 48 existing monthly underwriting values exactly. The successful standalone check took 53.8 seconds and wrote no application/database records. Only the fictional fixture was sent to the provider. An earlier whole-statement call timed out; page batching and deterministic date conversion address the observed problems. This is a fixture-specific live result, not a claim of support for arbitrary statement formats, encrypted PDFs or statements exceeding current upload limits.

## Implementation locations

- `fixtures/shree-electricals/generate_bank.py`, both bank PDFs, transaction oracle, `generate.py`, `verify.py` and fixture README: reproducible fictional sources and arithmetic verification.
- `src/domain/banking/{aggregate,read}.ts`: typed source validation, calendar-date conversion, decimal aggregation and current-source reads.
- `src/adapters/extraction.ts`, `src/domain/extraction/schema.ts`, `src/workflows/extraction-jobs.ts`: batch transcription, backward-compatible extraction parsing and atomic derivation/persistence.
- `prisma/schema.prisma`, `prisma/migrations/202612070015_bank_transactions/migration.sql`: additive immutable source/audit storage.
- `src/components/bank-monthly-summary.tsx`, application overview, borrower onboarding/portal and scoped global styles: monthly totals and derivation labels.
- `tests/banking.test.ts`, `tests/browser/banking.spec.ts`, PDF fixture transcription helper: numeric/source/date/coverage, adapter-batching and UI/persistence regression coverage.

Months use the **posted transaction date**, not the value date. Value dates remain in the audit trail and may legitimately fall outside the posted-date period. Same-day source ordering is retained. The additive migration was applied to the existing local demo without resetting or backfilling any case data.

Final regression: `MODE=replay VOICE_MODE=replay pnpm release:check` passed fixture verification, typecheck, build, 49 unit tests, 39 browser tests and diff checks. Evidence: `.private/release/2026-12-07T05-06-08.965Z/report.json`. After tightening evidence validation for explicitly printed zero balances, all 49 unit tests, typecheck, production build and the focused banking browser test passed again. Main demo web and worker processes were restarted only after confirming no active calls or leased jobs. No existing documents or cases were reset.
