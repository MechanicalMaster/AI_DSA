# CreditOS | Vertical Slice 01
Version 1.0 · 5 December 2026 · Implementation baseline

**Goal:** one authorised test call → verified DIY application → three real synthetic PDF uploads → deterministic financial assessment → human review → one fictional lender policy → approved CAM PDF → actual test email.

Read in order: `AGENTS.md`, `docs/VS-01.md`, `docs/ARCHITECTURE.md`, `docs/ACCEPTANCE.md`, `docs/TASKS.md`, `fixtures/shree-electricals/README.md`. `docs/BRD.md` is the unchanged master specification; VS-01 narrows scope, not the product vision. Start with task T00 then T01. Do not start all modules in parallel.

## Local replay setup (T01)

Use Node 24.23.0 (see `.nvmrc`), pnpm 11.25.0 and Docker Compose. Run these commands in the project directory on first setup.

```sh
pnpm install --frozen-lockfile
pnpm env:init
docker compose up -d --wait postgres
pnpm db:generate
pnpm db:migrate
pnpm db:seed
pnpm worker --once
pnpm dev
```

Open [CreditOS staff access](http://127.0.0.1:3000). Select Admin or Analyst, enter its password and click Sign in. The page confirms your role and offers Sign out. The usernames are `demo-admin` and `demo-analyst`. Their separate generated passwords are in the local `.env` under `ADMIN_PASSWORD` and `ANALYST_PASSWORD`. Use separate browser profiles to test both roles. Each endpoint returns the authenticated staff record after checking the active account and current role in PostgreSQL.

`env:init` generates secrets once and refuses to overwrite an existing file. Keep that file with the local database volume. The web server and database bind to loopback. Local staff accounts support the synthetic demo. Live mode requires configured model credentials. Run the worker in a second terminal with `pnpm worker`. It polls inspection and extraction jobs until interrupted. Use `pnpm worker --once` for a single polling pass.

On subsequent starts use `docker compose up -d --wait postgres` and `pnpm dev`. To stop, interrupt the web process and run `docker compose stop postgres`. Running `pnpm db:seed` again preserves staff status. An operator can run `pnpm db:reset` to restore the two demo accounts' roles and active flags while preserving their IDs and other records.

## Verification

```sh
pnpm typecheck
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm test:e2e
python3 fixtures/shree-electricals/verify.py
```

The browser suite requires the production build, the local Compose service and free port 3319. It creates a temporary database, migrates it, seeds twice, checks worker startup, exercises staff authentication and reset, then drops the test database. With Google Chrome installed, `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e` uses that browser.

See [T00 decisions](docs/T00.md) and the [T01 test record](docs/T01.md) for scope, integration prerequisites and results.

## Manual case skeleton (T03)

Sign in as Admin and choose **View applications**, then enter a synthetic business name and click **Create case**. The persisted detail page shows its DRAFT state, ID, version, outstanding work and creation timeline. **Download placeholder PDF** renders those case details through headless Chromium. Repeating the same creation request reopens the original case.

Install the renderer with `pnpm exec playwright install chromium` after installing dependencies. Alternatively set `PDF_BROWSER_CHANNEL=chrome` in the local environment to use installed Chrome. A rendering failure returns a retryable error while preserving the case.

The analyst sees only assigned cases. Manual cases start unassigned, and this skeleton collects only the business name. The requested amount remains unknown.

## Private PDF uploads (T04)

Open a case, select a PDF and click **Upload PDF**. Accepted files appear in private quarantine. Use **Refresh document status** after the worker processes the file. Only scanned, structurally valid PDFs have a download link. Maximum file size is 20 MB and maximum page count is 100. Reuploading identical bytes to the same case reuses its document.

In another terminal, start `pnpm worker`. Install ClamAV with a current signature database and configure `CLAMSCAN_PATH` if the executable is outside PATH. The worker invokes `clamscan` with an argument array and a 45-second timeout. Missing scanner or signatures cause bounded retries followed by manual review. This checkout currently has no configured scanner.

Private local files live under `STORAGE_ROOT` (default `.private`), outside the web root. The server and worker must share that directory. Use an absolute path when launching them from different directories. Files are content-addressed within a case and written without overwriting originals. Uploaded names never become storage paths.

Encrypted, unreadable, active-content and excessive-page PDFs require a safe replacement. The upload API accepts optional `replaces_id` for a same-case replacement with preserved history. Rejected originals stay private. Restore the scanner before supplying a replacement. Credit-approved and later cases require review before accepting new documents.

The T04 tests inject scanner results only in their isolated temporary storage/database. They verify quarantine, lease recovery and private download guards. They do not establish actual malware-scanner success.

## Extraction and source review (T05)

After inspection reaches READY, the worker queues extraction. Each parsed field includes its source page, verbatim quote, original unit, normalized value and confidence. Open **Source page** to inspect searchable text from that exact PDF page. The model output and original assertions remain distinct from the analyst's selected values.

As Admin, choose an analyst on the case and click **Assign analyst**. Sign in as that analyst to review and **Select fact**. Unknown values and confidence below 90% require further evidence. Conflicting assertions remain visible. Selection checks the current case version and rejects replaced source documents.

MODE=replay makes no model network calls. To use a recorded response, set REPLAY_EXTRACTION_DIR to a private directory containing files named <PDF-SHA256>.json. Each recording has {"sha256":"<PDF-SHA256>","output":<extraction-schema-output>}. Output must pass the same schema, entity and evidence checks as live output. Missing or invalid recordings produce manual review. The application never reads expected-results.json.

For real model extraction set MODE=live, LLM_API_KEY and LLM_MODEL in the private environment, using an approved model that supports PDF input and structured output. Restart the server and worker. ClamAV must scan each upload successfully first. The adapter submits the actual synthetic PDF to the OpenAI Responses API and validates its structured response. Schema/evidence-invalid results are retried once, then require manual review.

After correcting configuration, **Retry extraction** requeues a failed extraction. New attempts have separate model-run metadata. Model run IDs, prompt/schema versions, mode, input hash, provider ID, duration and outcome are retained. Source content and model keys are excluded from logs.

Financial calculations and credit approvals remain pending their subsequent tasks. A09's real-model exactness gate requires an actual configured model run. Replay tests establish persistence and validation behaviour.

## Financial workbench (T06)

Open a case and choose **Financial workbench**. The assigned analyst reviews and selects extracted facts in the case detail, then confirms the as-of date, reserve, bank cash-flow basis, available headroom and inventory purpose. The example date and reserve in the form are unconfirmed fixture assumptions until the analyst saves them with a review note.

The worker recalculates after document parsing, fact selection or assumption confirmation. **Recalculate** requests a calculation explicitly. **Refresh analysis** shows the saved snapshot when the worker finishes. An unsaved current-input preview is labelled while computation is pending.

The workbench shows the two-year financial spread, five ratios, monthly bank movements, statement/balance checks, six 30-day forecast buckets and indicative incremental funding. Source amounts link to the selected PDF page. Source runs retain their replay/live labels. Unknown or unreviewed prerequisites remain explicit.

The baseline repeats prior matching calendar-month net movements without adding requested funding. Existing debt service embedded in bank debits is included once. Accessible undrawn headroom reduces the funding gap once. The gap rounds upward to a whole lakh. Incomplete evidence, broken balances, unknown capacity, a request below the gap or an ending forecast below reserve holds the proposal for review. A zero gap recommends no incremental finance.

Analyses and assumption revisions are immutable. The input hash binds selected fact IDs, evidence, document hashes/versions, source mode, assumptions and calculation version. Repeated jobs reuse the same snapshot. Replaced source documents and changed assumptions produce new inputs and preserve earlier results. Credit approval, GST discrepancy resolution and lender policy evaluation have their later task gates.

## Credit discrepancy review (T07)

Open **Credit review** on a case to inspect GST/revenue variance and its source pages. **Analyst query queue** lists assigned outstanding findings. Queries remain internal. The assigned analyst uploads the reconciliation PDF, waits for extraction/current analysis, then records an explanation and chooses the supporting evidence to resolve it. The raw variance remains visible beside resolution history.

Use **Mark document reviewed** after inspecting each parsed source. Credit prerequisites require reviewed financial, bank and GST documents, confirmed identity/purpose, complete financial inputs, resolved material issues and a current lender evaluation. The approval action arrives in T09.

Material changes invalidate earlier approval revisions. After submission, new evidence opens a manual amendment task while preserving the sent analysis.

T08 adds the single fictional lender policy and source-linked matching page on each case. See [T08 verification and scope](docs/T08.md). Credit approval/CAM remains T09.

T09 adds current-snapshot credit approval, controlled CAM generation, immutable narrative revisions and separate PDF-hash approval. Open **CAM review and submission** from a case. See [T09 verification and limitations](docs/T09.md). Explicit replay recordings use `REPLAY_CAM_DIR`; no runtime fixture narrative is fabricated.

T10 adds test-email submission, duplicate suppression, signed delivery webhooks, uncertain-delivery reconciliation and separate mailbox-receipt verification. Replay sends no email and does not mark a case submitted. See [T10 provider setup, verification and pending live gates](docs/T10.md). Live credentials and a consented mailbox remain required;

T11 adds **Borrower invitation** on open admin cases, consented invitation mail, email OTP, a separate scoped borrower session, logout and resume at `/borrower`. In replay, the admin invitation page shows accepted synthetic mail; live mode never shows codes or links to staff. See [T11 security decisions, verification and live prerequisites](docs/T11.md).

T12 adds adaptive borrower questions, document-first source confirmation, typed INR/choice controls, immutable borrower declarations, upload progress and a manual assistance request. Declarations remain separate from analyst-reviewed financial facts. See [T12 scope and verification](docs/T12.md).

T13 adds **Import and review leads** on the admin home page, with fixed-header XLSX preview, row errors, transactional deduplication, repeat-import counts and private lead detail. Blank fixture contacts stay non-dialable; import sends nothing. See [T13 implementation and verification](docs/T13.md).


## Browser voice demo (T14)

The approved demo uses **OpenAI Realtime + WebRTC**, with no telephone number, telephony account or public WebSocket server. The test participant is present at the admin's browser. Default replay uses labelled typed utterances and makes no voice-provider request.

To enable real microphone audio, put these values in the private `.env` and restart web and worker:

```dotenv
LLM_API_KEY=<your OpenAI project API key>
VOICE_REALTIME_MODEL=gpt-realtime-2.1
VOICE_MODE=live
```

Open Leads → a lead → Web voice demo. Review the introductory script/FAQ and record prior permission and participant audio-processing consent. Use Chrome on localhost or HTTPS and allow its microphone. Transcript retention is separately requested in the conversation. There is no telephone dialing or guest calling link in this demo. `VOICE_MODE` is independent of global `MODE`; live voice plus replay documents/email is explicitly mixed mode. See [T14 implementation and live limits](docs/T14.md).

## Release checks and isolated demo reset (T15)

```sh
pnpm release:check
pnpm live:preflight
pnpm live:preflight --vs01-live
pnpm demo:sandbox
# Stop that sandbox's web/worker before an explicit reset:
pnpm demo:sandbox --reset <printed-sandbox-name> --confirm
```

The sandbox command prints its private env-file path and web/worker launch commands, not credentials. It creates/resets only an ownership-verified isolated synthetic database; it refuses the main demo database. Interactive document processing still requires a real scanner and explicit replay recordings. `demo:recordings` prepares only synthetic hash-matched replay inputs, and refuses live mode. The full replay workflow and pending live release evidence are in [T15](docs/T15.md). CI never treats replay as physical voice, real model exactness or actual mailbox receipt.

## Share the local demo with Cloudflare Tunnel

The current named Cloudflare Tunnel exposes this Mac's app at `https://predixiondemo.ronaksethiya.com`, with the existing local worker/database. See [start, stop, URL configuration and verification](docs/CLOUDFLARE.md). Keep the Mac awake and connected; provider modes and credentials remain controlled by the private `.env`. A Quick Tunnel is also documented as an optional temporary fallback.

## Optional Railway + Supabase deployment

The hosted demo runs the web app and durable worker together on Railway, with one private `/data` volume and Supabase Postgres. Deploy in replay mode before API keys are available. Follow [deployment setup, variables and verification](docs/RAILWAY.md) and [.env.railway.example](.env.railway.example). The Docker image excludes local secrets/data; startup applies migrations and can add the two staff accounts without resetting cases. Real audio/email and a separate borrower voice-call link are not implied by deployment.

Current email recipient policy: any single valid recipient address is accepted; no `TEST_EMAIL_ALLOWLIST` is required. Existing authentication, confirmed recipient/consent, CAM approval, attachment integrity and duplicate-send controls still apply. See [email setup and the explicit policy amendment](docs/EMAIL_POLICY.md).

For borrower verification, saved-progress resume, session/link expiry and manually starting the lead voice demo, see [Borrower journey and voice demo](docs/BORROWER_JOURNEY.md). New invitations and OTP emails use branded HTML and matching plain-text fallbacks.
