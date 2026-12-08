# Cloudflare Tunnel demo

## Named tunnel (current configuration)

Public origin: **https://predixiondemo.ronaksethiya.com**. Named tunnel `predixion.ai`, ID `4ce60962-3e0c-48ba-9956-bde2698308d9`, routes that hostname to `http://127.0.0.1:3000`; unmatched hosts return 404. The proxied CNAME belongs to the authorized `ronaksethiya.com` DNS zone. The tunnel's display name is independent of the public domain.

The connector runs as the user login service `local.creditos.named-tunnel`, configured in `~/Library/LaunchAgents/local.creditos.named-tunnel.plist`, with automatic restart. Its token is stored privately outside the repository in `~/.cloudflared/predixion-token`; never commit or paste it. Logs are `/tmp/creditos-named-tunnel.log` and `/tmp/creditos-named-tunnel.err`. This starts the connector at login; the app, worker, Docker/Postgres and internet must also be available. A stable hostname does not provide independent hosting or availability while the Mac sleeps.

The private `.env` now uses `APP_BASE_URL=https://predixiondemo.ronaksethiya.com`. After editing credentials or provider settings, restart both app and worker. Staff passwords are compared exactly to their corresponding `.env` values, with no length or uniqueness policy. Session/OTP signing secrets retain their cryptographic requirements. Invalid infrastructure settings block startup; complete a public health/sign-in/upload smoke after correcting them rather than assuming DNS connectivity means the application is healthy.

```sh
launchctl print "gui/$(id -u)/local.creditos.named-tunnel"
launchctl kickstart -k "gui/$(id -u)/local.creditos.named-tunnel"
# Stop the named connector until explicitly bootstrapped again:
launchctl bootout "gui/$(id -u)" ~/Library/LaunchAgents/local.creditos.named-tunnel.plist
# Start it again:
launchctl bootstrap "gui/$(id -u)" ~/Library/LaunchAgents/local.creditos.named-tunnel.plist
```

The stable Resend webhook address is `https://predixiondemo.ronaksethiya.com/api/webhooks/email`. Real email still requires its existing provider/mode/consent configuration. Create fresh invitations using the stable origin; a retired quick-tunnel URL does not redirect automatically.

## Earlier Quick Tunnel setup (optional fallback)

Earlier demo topology: browser → Cloudflare Quick Tunnel → this Mac's production Next server on port 3000, with the existing local worker, Postgres and private files. Railway is optional and is not needed for this setup. Supabase MCP authentication does not move the local database or change this topology.

The tunnel was installed using Homebrew (`cloudflared` 2026.3.0). It is running under the current macOS login session as `local.creditos.tunnel`, using HTTP/2 to reach Cloudflare. The app's private `.env` `APP_BASE_URL` was changed to the exact public HTTPS origin and the web/worker restarted. No API keys were added, no database reset occurred and provider mode remains replay.

## Use and availability

- Open the current public HTTPS URL from the tunnel log. Staff sign in with their existing configured credentials; borrowers use scoped invitation links. Share borrower invitation URLs with participants rather than staff credentials.
- Keep this Mac awake, its lid open, Docker/Postgres running, the web/worker running and the internet connected. `local.creditos.demo-awake` runs `caffeinate -i` to prevent idle sleep during this demo; it cannot keep the service available through a shutdown, closed lid or lost network.
- Quick Tunnel addresses change when a new tunnel is created and have no uptime guarantee. See [Cloudflare Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/). A stable hostname can later use a named Cloudflare Tunnel and a domain you control.
- The canonical URL is now the tunnel address. Use it for sign-in and uploads; mutations from `localhost` will fail the existing origin check while this public origin is configured. Existing localhost cookies do not transfer to the public host.
- Real email and voice remain separately gated by their provider settings. When configured later, use the current public address for invitation links and `/api/webhooks/email`. Update/reissue links if their old tunnel is retired. The separate borrower voice-join link is still outside the implemented flow.

## Inspect, stop and restart on this Mac

```sh
# Current public address and connector status (logs contain no app credentials):
rg -o 'https://[a-z0-9-]+\.trycloudflare\.com' /tmp/creditos-tunnel.err
launchctl print "gui/$(id -u)/local.creditos.tunnel"

# End public access and idle-sleep prevention:
launchctl remove local.creditos.tunnel
launchctl remove local.creditos.demo-awake
```

After stopping, restore `APP_BASE_URL=http://localhost:3000` in the private `.env`, then restart web/worker:

```sh
launchctl kickstart -k "gui/$(id -u)/local.creditos.t01.replay"
launchctl kickstart -k "gui/$(id -u)/local.creditos.t04.worker"
```

To start a new tunnel after removing the old job, archive/clear its old logs first so an obsolete address isn't mistaken for the new one:

```sh
: > /tmp/creditos-tunnel.log
: > /tmp/creditos-tunnel.err
launchctl submit -l local.creditos.tunnel \
  -o /tmp/creditos-tunnel.log -e /tmp/creditos-tunnel.err -- \
  /opt/homebrew/bin/cloudflared tunnel --url http://127.0.0.1:3000 \
  --protocol http2 --no-autoupdate
launchctl submit -l local.creditos.demo-awake -- /usr/bin/caffeinate -i
```

Read the new HTTPS URL, set `APP_BASE_URL` to it in `.env`, and restart web/worker with the commands above. Verify `/api/health`, sign-in and upload preview using that public URL. These are session jobs, not a new boot-time production service. The current app's polling/WebRTC setup does not rely on SSE, which Quick Tunnels do not support.

## Observed verification

Public `/api/health` returned HTTP 200. A real browser staff sign-in succeeded through the tunnel, followed by authenticated synthetic XLSX lead preview returning HTTP 200 and a rendered preview table. Geist typography and the stylesheet loaded. Preview did not commit a lead import. This verifies public app access, not real email, audio or model extraction.

This setup does not cancel any existing Railway resources. If resources were created there, stop/delete the unused services and review billing separately.

## Lower-cost live OpenAI demo configuration

The local demo uses `LLM_MODEL=gpt-4.1-mini` for document extraction and CAM narrative, `VOICE_REALTIME_MODEL=gpt-realtime-2.1-mini` for WebRTC voice, and `VOICE_MODE=live` / `MODE=live`. Both use the existing server-only `LLM_API_KEY`. See [document model](https://developers.openai.com/api/docs/models/gpt-4.1-mini) and [Realtime mini model](https://developers.openai.com/api/docs/models/gpt-realtime-2.1-mini). Model access/configuration is separate from measured extraction accuracy and a consented live conversation. Existing evidence/financial/approval and email recipient-binding guards remain enforced. Email requires its separate Resend credentials even though it shares global `MODE`.


## Release 02 foundation service check (8 December 2026)

The stopped existing Postgres container was restarted without recreating its volume. Migration 21 was deployed only after a verified private backup/restore dry run and passing legacy regressions; all Release 02 feature flags remain off. See [T01 rollout evidence](releases/release-02/R02-T01.md).

The worker now has a persistent user login service at `~/Library/LaunchAgents/local.creditos.t04.worker.plist`, with repository WorkingDirectory and the same Node/tsx worker command. It reads the existing private `.env`; the plist contains no credentials. Logs are `/tmp/creditos-t04-worker.log` and `/tmp/creditos-t04-worker.err`. The app continues under `local.creditos.t01.replay` (historical label; actual mode comes from `.env`). Both require Docker/Postgres to be running. Public health currently verifies app/database connectivity; it does not establish worker/provider/email health.
