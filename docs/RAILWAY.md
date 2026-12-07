# Railway + Supabase demo deployment

This deploys the existing VS-01 application, not a new functional slice. Start in explicitly labelled replay mode; no API keys are needed to sign in, import leads or explore the existing workflows. Real mail, real model extraction and browser audio remain off until configured and independently tested. No public borrower voice-join route is introduced.

## Deployment decision

Use **CreditOS on Railway** (this Dockerfile) and a **dedicated Supabase Postgres project**. Attach one volume at `/data` to CreditOS. Do not add a Railway Postgres service for this topology. CreditOS runs one web process and one worker under a supervisor in the same container. Both access the same private file volume; PostgreSQL remains the authoritative state and job queue. Do not split the worker into another Railway service with a separate local disk: the current filesystem adapter requires shared files. This is a single-replica demo, not a horizontally scaled production topology.

The current Railway [volume reference](https://docs.railway.com/volumes/reference) allows one volume per service, prohibits replicas with volumes, and lists one volume per Free project, three for Trial and ten for Hobby. This Supabase topology needs only the one Railway file volume and therefore fits that volume-count limit; compute, memory, storage and credit limits still apply. ClamAV and headless Chromium also need memory beyond a minimal web-only instance; start with at least 2 GB available and measure actual peak usage. Do not promise that free credits cover continuous operation. Expect a short interruption during redeploys with a volume.

## Files supplied

- `Dockerfile`: Node 24.23.0, pnpm 11.25.0, frozen dependency install, generated Prisma client and production Next build; bundled Chromium/system libraries, ClamAV, unprivileged application processes and init/signal forwarding.
- `.dockerignore` and `.railwayignore`: exclude local secrets, database/storage artifacts, caches and browser test artifacts. The fixture oracle is excluded from the image. Build and runtime never copy the local `.env` or `.private` data.
- `.env.railway.example`: variable names and safe initial modes; no credentials.
- `scripts/railway-start.mjs`: validates hosting configuration, deploys committed migrations, optionally performs additive bootstrap, locks down Supabase public API grants, then supervises web/worker and the scanner updater. Required web/worker exit fails the deployment; there is no silent web-only service.
- `GET /api/health`: uncached, non-sensitive readiness check for configuration/database, worker event-loop heartbeat and private storage access. Returns 503 when unavailable; does not claim provider readiness, successful document scanning or job completion.
- `scripts/test-railway.mjs`: isolated Docker/Postgres/volume deployment smoke. No main demo database access.

Railway automatically detects the root Dockerfile. Configure the few service settings below in the dashboard; no deprecated `railway.json`/`railway.toml` config is required. See [Docker builds](https://docs.railway.com/builds/dockerfiles) and [health checks](https://docs.railway.com/deployments/healthchecks).

## First deployment

1. Make the prepared checkout available in your private GitHub repository, then create a Railway project. Create a separate **Supabase project dedicated to this synthetic demo**, preferably in a nearby region. Disable the Supabase Data API in its API settings before the first migration; this app uses server-side Postgres connections, not PostgREST or Supabase Auth. Do not use a populated/shared Supabase project. Alternatively upload the checkout with Railway CLI; `.railwayignore` excludes local secrets. Do not upload the existing local database or private storage.
2. Add a service from the repository with the project root as its root directory. Keep Dockerfile detection enabled. **Leave Build Command, Start Command and Pre-deploy Command blank.** The image builds itself and its entrypoint handles migration/startup. Do not replace the start command with `pnpm start`—that omits the worker.
3. Attach a volume to CreditOS at exactly `/data`. Leave its replicas at one. Turn off serverless/app sleeping: this app has an active worker and browser voice sideband connections. Keep Railway and Supabase geographically close. No Railway Postgres service is needed.
4. Generate the service's public domain, then set the variables below before the first successful deployment. An initial attempt without variables/volume deliberately fails closed. Use the exact HTTPS origin without a path. That address is used for invitations, secure cookies and same-origin actions; accessing a different alias will reject mutations. A custom domain requires changing this value and redeploying, and old invitation URLs should be reissued if their old hostname is retired.
5. Set Healthcheck Path to `/api/health`, timeout to 300 seconds, Restart Policy to On Failure (bounded retries, e.g. 5), and configure at least 30 seconds of graceful shutdown if available. The web server binds `0.0.0.0` and honors Railway's `PORT`. Do not manually hardcode a target port that differs from `PORT`.
6. Deploy. Startup runs `prisma migrate deploy` and, if opted in, creates only the two staff users and fictional lender policy. It never resets cases, creates completed applications, grants approval or restores a disabled account. The original local-only seed/reset guards are unchanged.
7. Open `/api/health` and confirm `{"status":"ok"}`. Open the root URL and sign in as Admin with your configured `ADMIN_PASSWORD`, then check Applications and Leads. Set `DEMO_BOOTSTRAP=0` after initial success and redeploy. It is safe to leave it enabled briefly because repeated initialization is additive; it will fail on conflicting/disabled staff rather than silently fixing them.

### Variables for the initial replay deploy

| Variable | Value |
|---|---|
| `DATABASE_PROVIDER` | `supabase` |
| `SUPABASE_DEDICATED_DEMO` | `1`; authorizes lockdown of the dedicated project’s public-schema API grants |
| `DATABASE_URL` | Supabase **Session pooler**, port **5432**, database `postgres`, with `?sslmode=verify-full` |
| `DIRECT_URL` | The same session-pooler URL for this single-instance demo; used by migration CLI |
| `APP_BASE_URL` | `https://YOUR-SERVICE.up.railway.app` or your configured canonical domain |
| `MODE` | `replay` |
| `VOICE_MODE` | `replay` |
| `DEMO_BOOTSTRAP` | `1` for initial additive setup, then `0` |
| `SESSION_SECRET`, `OTP_SECRET` | Two separate randomly generated values, at least 32 characters each |
| `ADMIN_PASSWORD`, `ANALYST_PASSWORD` | Staff passwords matched exactly to environment values; no length or uniqueness policy |
| `TEST_EMAIL_ALLOWLIST` | Exact comma-separated consenting demo inboxes; no wildcards. Required before creating invitations/submissions even in replay |
| `TRUST_PROXY` | `0`; conservative shared client-IP throttling until a trusted replacing proxy is established |

Generate each secret independently with a password manager or `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Enter secrets only in Railway Variables, never in committed files or chat. Changing session/OTP secrets invalidates existing authentication; changing passwords does not by itself revoke existing 30-minute staff cookies. Share borrower invitation URLs rather than staff credentials with participants.

The image sets `DEPLOYMENT_TARGET=railway-demo`, private paths below, browser channels and scanner executable. Retain these defaults. Railway must supply `RAILWAY_VOLUME_MOUNT_PATH=/data` from a real mounted volume; do not set a fake value to bypass validation.

| Path | Purpose |
|---|---|
| `/data/private` | Uploaded PDFs, CAM files and other private artifacts |
| `/data/replay/extraction` | Explicit hash-bound extraction recordings, if supplied |
| `/data/replay/cam` | Explicit context-hash-bound CAM recordings, if supplied |
| `/data/clamav` | Downloaded virus definitions, preserved across redeploys |

The image contains no local borrower records or replay recordings. Without explicitly supplied recordings, uploaded PDFs cannot magically produce replay extraction or CAM output; the existing unavailable/manual-review behavior remains. For a full replay demonstration, transfer only operator-prepared synthetic recordings into the corresponding volume directories through Railway SSH/files tooling. The local `demo:recordings` command remains restricted to the owned local demo database. Do not disable that guard to run local reset or authoring utilities against Railway. CAM recordings are application/context specific and must be prepared for the target context or use the real model once keys are configured. This deployment does not introduce a runtime fixture fallback.

FreshClam runs in the background and downloads definitions into the volume. Startup does not block web sign-in while waiting for the CDN. **Uploads never bypass malware scanning:** missing/stale/unavailable definitions or scan failures retain quarantine/manual review behavior. Before a document demo, inspect updater logs and verify `/app/deploy/clamscan.sh --version` and a scan of a synthetic PDF through Railway SSH. If necessary refresh with `gosu node freshclam --config-file=/app/deploy/freshclam.conf` when the daemon is stopped. Account for signature downloads, storage usage and scanner memory. The public health endpoint does not certify scanner or provider readiness.

## Supabase connection and permissions

In Supabase, choose **Connect → Session pooler**, not Transaction pooler. Copy the exact region/host and username (`postgres.PROJECT_REF`) from that project. Replace the password with the **database password**, URL-encoded if it contains reserved characters. Add `sslmode=verify-full`. Put the same value in Railway `DATABASE_URL` and `DIRECT_URL`; do not include quotes around the stored variable. These are secret database URLs, not the Supabase project HTTPS URL, anon key or service-role key. No `NEXT_PUBLIC_SUPABASE_*` variables or client-side database SDK is needed.

Session mode on port 5432 supports IPv4 and session continuity, including Prisma migration locks. The port 6543 transaction pooler is intentionally rejected by hosted validation. A direct connection can work when IPv6 is reachable, but session mode is the documented simplest setup. See [Supabase Prisma setup](https://supabase.com/docs/guides/database/prisma) and [connection methods](https://supabase.com/docs/guides/database/connecting-to-postgres).

The native Prisma migration engine uses different TLS options from the app’s `pg` driver. `prisma.config.ts` converts `verify-full` into `sslmode=require&sslaccept=strict` for the CLI only. Runtime `pg` retains `verify-full`, requiring certificate and hostname validation. Never set `NODE_TLS_REJECT_UNAUTHORIZED=0`, use `no-verify`, or accept invalid certificates. If your endpoint requires its project CA, obtain it from Supabase and make it available as a private file, e.g. `/data/ca.pem`, then add URL-encoded `sslrootcert=/data/ca.pem` to **both** URLs; migration configuration maps that to Prisma’s CA option. Test the exact endpoint before enabling live providers. Enable Supabase SSL enforcement as well where available.

After every migration and before web/worker startup, `scripts/supabase-lockdown.ts` runs `deploy/supabase-lockdown.sql` using the migration owner. It revokes public-schema/table/sequence/function privileges from `PUBLIC`, `anon` and `authenticated`, including future defaults for that migration role. This prevents Supabase’s public API roles from reaching staff, borrower, token or document metadata if the Data API is accidentally enabled later. It does not change the app’s existing staff/borrower session checks or add Supabase Auth. The script intentionally fails if roles/privileges are unexpected. It is appropriate only for a **dedicated project**; do not enable it on a database serving other applications. An initial `P3005`/non-empty-schema error requires operator review, not `db push`, `migrate reset`, dropping Supabase schemas or blindly marking migrations applied.

The app’s Prisma pools are capped at four connections per process, with a 15-second connect timeout. Worker jobs and readiness probes also open short-lived direct `pg` connections, so allow headroom and monitor the project’s connection limits; four is not a global connection cap. Use a single instance for this demo. Never expose database credentials to borrowers. Free Supabase projects may pause or impose resource limits; check project status before a scheduled demo. No hosted Supabase connection has been verified without your project URLs.

## Enable providers later

**Browser audio:** add server-only `LLM_API_KEY`, `VOICE_REALTIME_MODEL` (a model actually enabled for the project; the current example is `gpt-realtime-2.1`), set `VOICE_MODE=live` and redeploy. `MODE` can remain replay. Test with a consenting participant using a supported browser, HTTPS and microphone permission. The existing lead screen starts that browser's call. It does not dial a telephone or generate a participant-facing call link. See [OpenAI WebRTC](https://developers.openai.com/api/docs/guides/voice-webrtc).

**Emails and live documents:** current email mode follows `MODE`; it is not independently configurable yet. Do not switch `MODE=live` just to test email without completing model prerequisites. Add `LLM_API_KEY`, `LLM_MODEL`, `EMAIL_API_KEY`, `EMAIL_FROM` (single mailbox on your Resend-verified domain), `EMAIL_WEBHOOK_SECRET` and exact `TEST_EMAIL_ALLOWLIST`. Configure Resend's delivery/bounce/complaint webhook to `https://YOUR-DOMAIN/api/webhooks/email` and use its signing secret. Configure only the event types handled by that endpoint. Then switch `MODE=live`, redeploy and perform an explicit approved test. Test sender restrictions apply; see [Resend domain requirements](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain).

Do not replay an uncertain live delivery automatically. Use existing reconciliation/reissue controls and approval gates. Invitations created in replay retain replay provenance; create a fresh consented live run instead of presenting old replay mail as real. Verify an actual invitation and OTP in a consenting test inbox and verify CAM receipt/attachment hash separately. Provider configuration presence is not a passed live test.

## Release and recovery checks

- Local regression: `pnpm release:check`; live gates remain blocked until an actual approved provider smoke is recorded.
- Container smoke: `docker build -t creditos-railway:demo .` then `pnpm test:deploy`. Requires Docker; creates disposable named database/container/volume resources and cleans only those resources. Tests secret exclusion, migrations/bootstrap, styled assets, configured-origin lead preview, Chromium PDF rendering, persisted files across redeployment and fail-fast worker shutdown. No external provider sends/calls.
- Remote operator smoke: open the styled sign-in, authenticate Admin/Analyst, import a synthetic lead, verify role restrictions, create a manual draft, upload a synthetic PDF after scanner readiness, inspect worker/job results, restart the service and confirm DB rows/files persist. Use real extraction only after keys; report missing replay recordings explicitly.
- Borrower URL smoke: send/create a fresh consented invitation only after real mail is enabled, open on a second device, request/verify OTP, confirm only that case is available, upload a synthetic PDF and resume. No borrower can use a laptop's `localhost` URL.
- Record remote deployment ID, image/commit, URL, timestamps, test outcomes and remaining live gates. Local Linux container results are not evidence of an actual Railway deployment.
- Back up **both** Supabase Postgres and the Railway `/data` volume before destructive maintenance. Rollback app code only when compatible with already-applied migrations; do not drop/reset the hosted database. Volume deletion removes files even if metadata survives in Postgres. Configure retention/explicit manual cleanup for synthetic demo data; there is no new automatic purge job.
- A public link is reachable by anyone who has it. Staff functions stay authenticated and borrower functions use scoped invitations/OTP. This deployment is for synthetic demo data, not a production compliance claim.

## Verification evidence

Local release run `.private/release/2026-12-06T17-33-53.582Z/report.json` passed fixture verification, typecheck, production build, 37 unit tests and 37 browser/integration tests (74 total), plus diff checks. It records the candidate worktree on base commit `88e9bdc` as dirty; this is not a clean-commit or hosted CI attestation. A focused rerun of all three deployment configuration/TLS tests passed after the final provider-selector guard.

The local HTTP app was restarted against the current build and `/api/health` returned 200. The Linux ARM64 Docker build passed with the same OpenSSL ABI in build/runtime and bundled Chromium. Tested local image manifest: `sha256:482c31b8c3542d30f0f480d1a1f5cd823bf25c2a4a99ca80f65260af7b66bc34`. `pnpm test:deploy` passed using disposable Postgres and file-volume resources: no local secrets/oracle in the image; committed migrations; additive/idempotent staff bootstrap; served CSS; correct-origin lead preview and foreign-origin rejection; native migration TLS rejects a non-TLS database; real Chromium PDF output as an unprivileged user; persisted files after container replacement; existing/future API-role privileges revoked; required-worker exit terminates the web service with failure. Resources were removed after the smoke. Evidence logs are retained privately under `.private/deployment-review/`; this test is a local Linux container simulation, not a live Supabase/Railway connection. The image contains all production changes; subsequent changes to host-only smoke assertions/CI metadata do not change the application behavior. The configured hosted CI will build/test AMD64; no hosted GitHub run is claimed. Hosted Railway/Supabase deployment, DNS, provider credentials, real mailbox receipt and live audio remain pending operator setup.
