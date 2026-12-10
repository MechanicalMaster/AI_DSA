# UX-02 · Borrower experience

The verified borrower opens a financing home, with shortcuts for a funding goal, documents and the assistant. The home reads the existing application and requirement ledger. The four steps are financing, business, documents and review. The borrower can also open any workspace tab directly. Staff screens keep their existing styles.

Financing choices write to the existing conversation checkpoint. A valid amount being edited is saved as a draft after the borrower pauses. Continue advances the question. A voice transcript enters the same draft flow as a typed answer. Funding confirmation still requires a saved business profile and an explicit attestation. The guided flow supports English and Hindi speech for the active question. The text concierge uses the existing borrower-safe progress and assistance topics.

The document screen accepts multiple searchable PDFs with no borrower-supplied category. The existing scanning and extraction worker determines the status, type, bank statement coverage and sourced suggestions. An identified field becomes a declaration only after the borrower chooses the value and confirms it. Source IDs and amounts are checked again at confirmation. The accountant help link opens the existing human assistance path. It does not grant another person access.

The credit history screen appears when mock bureau is available. Each person or business keeps separate permission, withdrawal and disclosure decisions. Submission uses the existing reviewed-information declaration and request-for-review endpoint.

## Rollout

- Enable `BORROWER_UX_02=true`, `INTELLIGENCE_02A=true` and `DIY_CONVERSATION=true` for the redesigned borrower workspace. Set `DIY_VOICE=true` to enable recording. In replay, set `MOCK_BUREAU=true` to verify the synthetic consent screen.
- UX-02 adds no migrations. Its underlying Release 02A features require the existing Release 02A migrations and the matching worker. The public demo has an earlier schema and build. Use a separate synthetic replay database for acceptance, then take a verified backup and coordinate the web and worker rollout before enabling the public workspace.
- For local verification, build with `CREDITOS_ISOLATED_BUILD=true` and run `pnpm test:e2e borrower-ux` with the workspace flags above and an isolated replay database. Run the existing browser suite separately with `BORROWER_UX_02=false` to exercise the earlier interface and Release 02 workflows.
