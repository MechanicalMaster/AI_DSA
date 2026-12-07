# Current email setup and recipient policy

User amendment, 7 December 2026: “keep it open. There is no explicit allow list.” This supersedes the earlier VS-01 test-mailbox allowlist requirement for this demo. The master BRD, original acceptance text and historical test reports are retained; their allowlist claims describe the previous policy, not current runtime behavior.

The app accepts any single syntactically valid recipient email address. `TEST_EMAIL_ALLOWLIST` is neither read nor required. Display-name addresses, multiple recipients, header injection and malformed addresses remain rejected. Admin invitation actions still require recipient confirmation and explicit permission. Borrower OTPs stay bound to the invitation's stored address; users cannot redirect them. Voice invitations still require the live call's confirmed address and explicit invitation consent. CAM sending still requires the current approved revision, sharing consent, bound recipient, exact PDF integrity, actor permissions and duplicate/uncertain-delivery controls. There is no new unauthenticated sending endpoint or automatic campaign/bulk emailing.

## Required private `.env` settings for real email

```dotenv
MODE=live
EMAIL_API_KEY=<Resend sending API key>
EMAIL_FROM=<single sender mailbox on your verified Resend domain>
EMAIL_WEBHOOK_SECRET=<Resend webhook signing secret>
```

Global live mode also requires `LLM_API_KEY` and `LLM_MODEL`. Use the existing configured model; provider credentials are never committed. The app now identifies missing variable names in invitation/submission errors instead of the old generic allowlist error. A valid sender string alone does not prove Resend domain verification or account delivery permissions.

Create a webhook in the [Resend dashboard](https://resend.com/webhooks) with endpoint `https://predixiondemo.ronaksethiya.com/api/webhooks/email`. Subscribe to `email.sent`, `email.delivered`, `email.delivery_delayed`, `email.bounced`, `email.complained`, and `email.failed`. Copy its signing secret into `EMAIL_WEBHOOK_SECRET` privately. A sending-only API key cannot manage/read webhooks; use the dashboard for this step. See [Resend webhook setup](https://resend.com/docs/api-reference/webhooks/create-webhook).

After saving `.env`, restart both processes on this Mac:

```sh
launchctl kickstart -k "gui/$(id -u)/local.creditos.t01.replay"
launchctl kickstart -k "gui/$(id -u)/local.creditos.t04.worker"
```

The historical service labels include `replay`; the actual provider modes come from `.env`. Use a fresh consented invitation/live run; an old replay mail record does not become an external send when the mode changes. Resend's own domain/test-sender restrictions still apply independently of this removed application allowlist. Actual mailbox receipt requires its own live verification.

## Verification

The amended policy passed fixture verification, typecheck, production build, 38 unit tests and 37 browser/integration tests (75 total), plus diff checks. Evidence: `.private/release/2026-12-07T03-20-27.061Z/report.json`. Old allowlist-negative tests were replaced with malformed-address checks; consent, recipient-binding, permission, duplicate-send and stale-approval tests remain. Local Resend configuration presence and signing-secret format checks pass after operator setup. No actual mailbox receipt is asserted by these replay/injected tests.
