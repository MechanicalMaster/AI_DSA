# Ledger-style financial statements and ratio normalization

User-authorized VS-01 source-format extension, 7 December 2026. The existing five ratio definitions, funding forecast, lender rules and approval gates remain unchanged. The master BRD is unchanged.

## Source reference and fictional fixture

The supplied reference contains a balance sheet and trading/manufacturing accounts for one financial year. Its balance-sheet page is largely an image, rotated relative to the page; referenced detailed lists and the indirect P&L are not attached. It was inspected locally as a layout reference only. No real entity, figures, signatures, auditor identity or source document was copied into the demo or sent to a provider.

`fixtures/shree-electricals/financials.pdf` is now a searchable, independently authored five-page pack:

1. Two-year debit/credit trading account: opening stock, net purchases, freight/cartage, direct labour, gross profit, sales and closing stock.
2. Horizontal balance sheet: proprietor capital, non-current borrowings, current credit/payables, net fixed assets, stock, receivables and cash.
3. Existing business and facility schedule (page 3 retained for borrower document-first prefill).
4. Complete P&L: indirect operating expenses, interest, depreciation, stipulated tax provision and net profit after tax.
5. Supporting direct-cost, operating-expense, fixed-asset and proprietor-capital schedules.

Both FY25 and FY26 are included so the growth ratio has an actual comparative period. Shree Electricals is an electrical-goods dealer: the report does not invent a manufacturing division. It contains no tax-law computation, competitor dataset, audit assurance, genuine signature or UDIN. Monetary source values are INR lakh; normalized inputs are exact INR decimals.

`generate_financials.py` regenerates only this pack and its test-only component oracle. Full `generate.py` delegates to it. Runtime code never reads either expected-results file.

## Source mapping and deterministic computations

The model identifies printed rows and supplies exact page quotes, mapping business labels such as sales → revenue, proprietor capital → equity, sundry debtors → receivables, sundry creditors → trade payables and net fixed assets → fixed assets. It must distinguish current CC from long-term debt and net book value from gross asset cost. Repeated schedule/carry-forward values produce one assertion per key and fiscal period. Each quoted occurrence is validated before consolidation. Only equal normalized values in FINANCIALS may consolidate, retaining a primary supported quote and the lowest confidence; conflicting values or unsupported quotes fail. Nonfinancial duplicate rules are unchanged.

For explicit two-year tables, `src/domain/financials/columns.ts` reads the printed column headers and row values directly. Once a model-mapped row is supported by the page text and its proposed value is one of the printed amounts, the parser binds both values to their actual fiscal columns. This recovers an omitted comparative and corrects a mistaken column association without calculating or inventing source amounts. Invalid dates/periods, unsupported values and ambiguous layouts are not repaired. `comparative-column-v1` provenance records the source periods and column for those facts. Single-year or unrecognized layouts retain ordinary source validation and unknown handling.

Extraction schema version 4 / prompt `extract-v4-financial-schedules` includes four additional reported keys: `opening_inventory`, `purchases`, `direct_costs`, `gross_profit`. Searchable financial reports use exact local page text as model input. Scanned/OCR ingestion remains outside this slice; unsupported/missing source evidence requires review, never invented values.

`src/domain/financials/derive.ts` uses decimal arithmetic to fill only **absent** subtotals whose complete source components are available:

| Value | Computation |
|---|---|
| COGS | opening inventory + net purchases + direct costs − closing inventory |
| Gross profit | revenue − COGS |
| EBITDA | revenue − COGS − operating expenses |
| EBIT | EBITDA − depreciation |
| PBT | EBIT − interest |
| PAT | PBT − tax |
| Current assets | cash + receivables + inventory + other current assets |
| Total assets | current assets + net fixed assets |
| Current liabilities | trade payables + CC outstanding + other current liabilities |
| Liabilities and equity | current liabilities + non-current debt + proprietor capital |

Already reported values are retained and checked against complete component sets. Incorrect subtotal labels or inconsistent values require manual review after the existing single retry. Explicit reported unknowns remain unknown; absent expense categories are not treated as zero. Original sparse financial recordings with printed subtotals remain supported.

The new pack deliberately does not print COGS, EBITDA, EBIT, PBT or current-asset/current-liability totals. The reference transcription produces twelve derived values (six per year). If an additional printed subtotal is not transcribed, it can also be derived from its complete evidenced components; missing operands stay unknown. All previous canonical financial values are preserved, including FY26 revenue 620 lakh, COGS 496 lakh, EBITDA 49 lakh, EBIT 43 lakh and equity 91 lakh.

Purchase basis is coherent with the new GST fixture: FY25 book goods purchases 430 lakh plus capital additions 10 lakh = GST purchases 440 lakh; FY26 goods 494 lakh plus capital additions 16 lakh = GST purchases 510 lakh. Goods cost also includes direct charges and stock movement. GST purchases must not be substituted for COGS. No additional purchase-matching credit rule is introduced.

## Evidence, review and ratios

Derived assertions use the existing immutable facts/evidence tables; no new migration is required. They carry `financial-normalization-v1`, normalized input amounts and signs, source pages and the IDs of their contributing facts. Nested calculations link to the previously derived input fact. Their sourceValue is null: the figure is calculated, not claimed to be printed. Model provenance remains attached to source transcription; deterministic computation is labelled separately.

Application detail provides expandable calculation inputs with source-page and input-fact links. Analysts must review/select the resulting facts before the financial workbench uses them. Replacement uploads, stale-analysis invalidation, document review, credit/CAM approval and case ownership are unchanged. Existing uploaded files and snapshots are not rewritten.

| Existing FY26 ratio | Unchanged computation | Result |
|---|---|---:|
| Revenue growth | (620−540)/540 | 14.814815% |
| EBITDA margin | 49/620 | 7.903226% |
| Current ratio | 200/129 | 1.55038760x |
| Debt/equity | (45+50)/91 | 1.04395604x |
| EBIT interest coverage | 43/14 | 3.07142857x |

All ratios are calculated by the existing `financial-v1` engine. They are not model outputs or values copied from a printed ratio sheet. Missing components or invalid denominators retain the existing unknown/hold behavior. The existing 50-lakh GST-sales discrepancy, six forecast balances and 30-lakh indicative facility baseline are preserved.

## Acceptance and implementation locations

- All five pages must render readably, both years must balance, and every source value must have a supported quote/unit/period.
- Actual PDF transcriptions plus deterministic derivation must reproduce every value in the prior financial oracle and all five ratios.
- Missing direct costs must not silently produce COGS/EBITDA; contradictory or mislabeled subtotals must fail.
- Derived facts must persist atomically, retain contributing fact IDs, be visibly labelled and remain subject to existing analyst selection.
- Existing end-to-end document, banking, GST, borrower, policy, credit, CAM, email and voice regressions must pass.

Changed locations: financial fixture generator/PDF/component oracle/verifier/README; extraction schema and adapter; `{columns,derive}.ts`; extraction worker; application fact evidence and financial workbench copy; PDF test authoring helper; unit financial derivation tests and source/extraction/financial browser regressions. The financial engine and database schema are not changed by this extension.


## Observed live check

On 7 December 2026, the configured `gpt-4.1-mini` model identified financial rows from the complete five-page synthetic pack. First-attempt validation produced 48 normalized reported assertions and 16 deterministic subtotals, reproduced every prior canonical financial value, and calculated all five ratios exactly: 0.14814815, 0.07903226, 1.55038760, 1.04395604 and 3.07142857. The standalone check took 23.6 seconds, sent only the fictional pack and wrote no case/database records. Earlier live checks exposed repeated closing-stock disclosures and omitted/misassociated comparative columns; source-validated consolidation and printed-column binding now handle those cases. This is an observed result for this fixture, not a claim of arbitrary scanned financial-statement support.

## Final regression evidence

`MODE=replay VOICE_MODE=replay pnpm release:check` passed fixture verification, typecheck, production build, all 53 unit tests, all 39 browser regressions and `git diff --check`. Evidence: `.private/release/2026-12-07T09-22-29.931Z/report.json`. Browser coverage verifies persisted derivation inputs reference actual facts, expands the calculation/source links, checks all five ratios and preserves the 30-lakh funding baseline. Every generated financial PDF page and the calculation UI were visually inspected. Regression databases were isolated and disposable; existing demo case data was not reset or rewritten.

The verified build was loaded into the local web/worker processes after confirming zero active calls and leased jobs. Local and Cloudflare-hosted sign-in pages and their stylesheets returned HTTP 200 after restart. To use the new source format in an existing case, upload a replacement financial PDF and review/select its new source and calculated facts; historical uploads remain immutable.
