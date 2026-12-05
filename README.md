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

`env:init` generates secrets once and refuses to overwrite an existing file. Keep that file with the local database volume. The web server and database bind to loopback. Local staff authentication supports replay only. Run the worker in a second terminal with `pnpm worker`. It polls inspection jobs until interrupted. Use `pnpm worker --once` for a single polling pass.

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
