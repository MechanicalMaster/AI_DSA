# Golden test case: Shree Electricals
All records are synthetic, unrelated to any actual merchant, bank or accountant. The date for financial calculations is 1 April 2026. FY25 and FY26 are fiscal years ending 31 March. All PDF tables are INR lakh, except dates, business facts and ratios. Convert amounts to INR by multiplying by 100,000. Never send these files to actual lenders; use test mailbox only.

## Files and order
- `leads.xlsx`: five fictional lead rows, with deliberately blank contact endpoints. Import all as non-dialable until an approved test number/email is provided. No invented real numbers. For testing, add consenting participant contact via admin before dial.
- `financials.pdf`: page 1 P&L, page 2 balance sheet, page 3 business and facility schedule. Two years, existing CC 50L sanctioned / 45L outstanding / 5L available.
- `bank-statement.pdf`: 12 monthly aggregates, not transaction-level banking. Opening 50L, ending 12L. Includes debt-service payments, no internal transfers/new funding; no double counting.
- `gst-summary.pdf`: FY26 supplies 670L; compare with 620L audited revenue.
- `reconciliation.pdf`: withheld until analyst investigates. Synthetic timing/basis difference 50L, residual zero after explicit human acceptance. Not tax advice or independent evidence of actual payments.
- `lender-policy.json`: one fictional lender, five mandatory rules; all pass after complete evidence. Not a real bank policy. Incomplete inputs yield UNKNOWN; hard fail cannot be waived.
- `expected-results.json`: test oracle only, never used as runtime input or supplied to model. Includes source facts, expected five ratios and six cash forecast points.
- `generate.py`: reproducible fixture generation, requires reportlab and artifact_tool (preinstalled in authoring environment; alternate generator may be used by engineering without changing data).
- `verify.py`: standard-library assertions for fixture arithmetic and policy baseline. Run `python verify.py` from any directory.

## Calculation definitions and ground truth
| Metric | Formula | Expected |
|---|---|---:|
| FY26 revenue growth | (620 − 540)/540 | 14.814815% |
| EBITDA margin | 49/620 | 7.903226% |
| Current ratio | 200/129 | 1.550388x |
| Debt/equity | (45+50)/91 | 1.043956x |
| EBIT interest coverage | 43/14 | 3.071429x |
| Raw GST variance | 670−620 | 50L |
| Raw variance fraction | 50/620 | 8.064516% |
| Residual after approved adjustment | 670−50−620 | 0 |

Historical baseline repeats the prior year's corresponding Apr–Sep monthly net movements (−10, −15, −16, +17, +15, +13 lakh) in six consecutive 30-day buckets. It is a deliberately simple seasonal model, not a daily forecast or independently verified repayment projection. Starting cash 12L. Closing balances at days 30/60/90/120/150/180: 2, −13, −29, −12, 3, 16 lakh. Peak negative position 29L, reserve assumption 6L, confirmed undrawn headroom 5L, incremental indicative requirement = 29+6−5 = 30L. Existing headroom assumed accessible; review repayment timing and proposed facility costs before any recommendation. Forecast recovers above reserve by day 180; this alone is not proof of affordability. All five ratios are defined as above; avoid silently substituting TOL/TNW or EBITDA interest coverage.

Test variants: withhold GST -> unknown reconciliation; upload same PDF twice -> one document; modify requested amount to 120L -> R3 fail; remove confirmed vintage -> R1 unknown; resolve query without evidence -> blocked; change verified facility limit after approval -> approval invalidated. A complete runtime must calculate values from document inputs, not from this oracle.
