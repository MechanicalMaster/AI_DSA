# T02 composite PDF intake

The borrower can upload a searchable PDF without selecting a category. The worker recognizes supported financial, bank and GST page headings after inspection. A combined PDF gets child document rows with immutable page ranges and one underlying object and hash. The existing queue, parser and evidence validation run independently on each section. Source evidence, bank row locators, and PDF downloads use the original source and page numbers. The headings cover controlled layouts. Unassigned or ambiguous pages in a detected combined PDF go to review.

The existing funding form shows the exact source excerpt for proposed amounts. Selecting a proposal fills the editable form. An explicit save creates the usual borrower confirmation, linked to the specific current extracted fact. Changes to the proposed value or its PDF invalidate the source link. Replacing the entire combined PDF removes its child ranges from current underwriting and keeps the prior evidence in history.

## Verification

- The addendum fixture verifier passed before work.
- The new Playwright test assembled an actual searchable 27-page PDF from three synthetic documents. It used replay model recordings, the existing PDF parser and jobs, and the verified borrower upload and funding screens. It passed range, hash, evidence, replacement, retry and confirmation assertions.
- An isolated upgrade preserved an existing synthetic case and its parsed source page. The database still rejected a duplicate source hash for the same case.
- The classifier and ledger unit checks passed. The suite does not represent a live extraction provider test. T03 builds on the borrower readiness and assistance channels.
