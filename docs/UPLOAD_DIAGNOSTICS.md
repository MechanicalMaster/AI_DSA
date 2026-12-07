# Upload failure diagnostics

The earlier message `Upload failed. Please retry.` could come from either a client/network/non-JSON response failure or the upload API's catch-all HTTP 500. That API catch did not retain the original exception. An exact historical cause cannot be recovered from that message alone.

Current checks found private storage writable, normal admin validation working, and a 2 MB request reaching the public tunnel/upload handler. The latter used synthetic non-PDF bytes and deliberately returned `400 Invalid PDF signature`; it saved no document and did not invoke scanning, extraction, email or voice. These probes do not establish the cause of the user's earlier failure.

## Where to look

- Beside the PDF upload form: the server's safe message, HTTP status, stable API error code, diagnostic category where available and a request reference. Gateway/non-JSON responses show their HTTP status. No-response failures are distinguished from server rejection.
- **Admin account / Account → Upload diagnostics**: the latest 50 failed authenticated admin upload records for that tenant, with time, reference, status, processing stage and error category. Sign in as Admin; analysts and borrowers do not receive this panel. Earlier failures are not retroactively reconstructed.
- Structured server stderr: `/tmp/creditos-t05-server.err` on the current local deployment. Match `document.upload_failed` and `requestId`.
- Private retained JSONL: `DIAGNOSTIC_LOG_DIR/uploads.jsonl` if configured; otherwise `STORAGE_ROOT/diagnostics/uploads.jsonl`, default `.private/diagnostics/uploads.jsonl`. The current file rotates at about 1 MiB with one retained predecessor. If private file logging fails, stderr remains the fallback.

Stages distinguish authentication, origin, case access, body reading, multipart parsing, file validation and document persistence. Unknown-error records retain safe exception type/system or database code, safe cause code and stack-frame locations. Raw exception messages, SQL payloads, filenames, document bodies, emails, cookies, API keys and passwords are not retained.

Known public error codes (`UPLOAD_BLOCKED`, `UPLOAD_FAILED`) and existing HTTP statuses remain unchanged. Additional diagnostic fields are optional. File limits, authorization, private quarantine, asynchronous processing, idempotency and underwriting are unchanged. Failed uploads keep the selected file so an operator can retry after checking the reason.

Request references are generated client-side, validated server-side and used for correlation; they are not authorization credentials. A reference with no server record can indicate a request that did not reach the API, a successful upload followed by a lost response, an expired authentication context excluded from the tenant panel, or unavailable file logging. Check stderr and the document list before drawing a conclusion.

## Changed files and verification

`upload.tsx` and a pure upload-response helper preserve safe server details and distinguish malformed/gateway responses. The documents route records structured stage/error diagnostics. `src/server/upload-diagnostics.ts` handles sanitization, correlation, private rotation and tenant filtering. The existing Account page contains the admin-only panel. Unit/browser tests cover transport/application response handling, safe log content, tenant isolation and admin-only rendering.

## Confirmed cause and fix

Instrumented retry `a0dbcb18-3cb7-45b1-b3d3-0e82b30515b3` confirmed HTTP 500 / `ENOENT` at `PERSIST_DOCUMENT`, specifically Node `mkdir` inside private storage. `lsof` confirmed the launchd web process had working directory `/`, while the worker was correctly running from the repository. Relative `STORAGE_ROOT=.private` therefore resolved differently in the web process, attempting to create `/.private` rather than project storage. Retained file diagnostics had the same relative-path problem; stderr captured the failure.

The web service now uses `/Users/ronak/Library/LaunchAgents/local.creditos.t01.replay.plist` with `WorkingDirectory=/Users/ronak/Coding/AI_DSA`. Local `.env` also sets STORAGE_ROOT to the absolute existing project private directory, preserving credentials and existing data. The service was reloaded after checking for active calls/jobs. The original structured diagnostic was recovered from stderr into the corrected private log directory, keeping its original timestamp/reference. The Admin Account panel now displays it. This was a local startup/storage configuration fault, not a document-content, database-schema or OpenAI extraction failure.

Verification: the release check passed fixture verification, typecheck, production build, 55 unit tests, 40 browser tests and diff checks (`.private/release/2026-12-07T10-24-58.337Z/report.json`). Subsequent safe stack-frame logging and stable error-code compatibility checks passed the 55 unit tests, typecheck, production build and focused diagnostics browser test again. No uploaded documents or case records were created by the main-environment probes. The verified web process was restarted after confirming no active calls or leased jobs.
