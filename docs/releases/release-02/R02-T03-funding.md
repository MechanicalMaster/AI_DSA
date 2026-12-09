# R02-T03 guided funding

The borrower portal can offer a guided funding panel after the borrower saves their business profile. It asks for purpose, amount and existing cash-credit details. It resumes the latest draft on the same verified application. With an unknown facility, the confirmed funding record retains null limits and balances.

Each command checks the current application and checkpoint versions under the application lock. Replaying a request returns the prior result, while a stale tab reloads the current checkpoint. The active profile revision scopes a draft. Confirming the review uses the same profile and fact-declaration transaction as the existing funding form. The checkpoint uses existing immutable application events and requires no database migration.

The server and portal use the default-off `DIY_CONVERSATION` switch. The guided funding panel runs a deterministic question sequence. This increment covers funding only. The broader T03 conversation, document-first source suggestions and structured model response handling remain open. T04 owns live media work.

Typecheck and production build passed. Eight existing borrower profile tests passed with the switch on. The new browser test passed on rerun after correcting its locator to wait for the next question's select control. It verifies reload, idempotency, stale actions, rejected markup, cross-case access, review focus, and confirmed versus draft values. Mobile and desktop screenshots were reviewed.
