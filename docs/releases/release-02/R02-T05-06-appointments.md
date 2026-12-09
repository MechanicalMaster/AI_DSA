# Appointment and manual field visit workflow

A verified borrower can request a callback or visit from the existing application. The request records the preferred IST time and note. An administrator schedules or reschedules it with an executive from the same workspace. Bookings lock the executive's row before checking overlap across applications. Borrowers see appointment status and dates. They can continue the application during scheduling.

The executive signs into a restricted appointments workspace. It shows assigned appointments, selected borrower declarations, current processed-document count, and visit notes. Start, note and complete actions use the existing immutable event history and optimistic version checks. Admin cancellation is audited. Executive sessions do not enter the analyst workspace or gain underwriting rights. The existing analyst meeting workflow continues separately.

The workflow uses migration 22 and the default-off FIELD_COPILOT switch. Enable it together with a private FIELD_PASSWORD and the interactive demo field account provisioned by `pnpm exec tsx scripts/provision-field.ts`. This command is restricted to the local demo or isolated test database. To roll back, turn off the switch and keep the additive data.

The browser test passed with the flag on and a synthetic field password. It exercised borrower request, admin scheduling, overlap rejection, field sign-in, unassigned-case denial, briefing and notes, completion, borrower-safe status and denial of the analyst workspace. Three foundation tests also passed. The first run found that the disabled appointment page was prerendered. Reading the session first makes the flag evaluation request-time. Mobile and desktop screenshots were captured. The backup, restore and migration dry run preserved 53 existing tables and verified six stored objects. Evidence is in `.private/backups/r02-t01-2026-12-09T04-54-49.947Z/report.json` and `.private/release/r02-appointments-tests.log`.

This increment covers manual appointment and visit operations. Reminder delivery, field media capture, suggestions, and structured reports remain open.

The full legacy run with rollout flags off passed 67 unit and 62 browser tests. Three tests for disabled features skipped as intended. Evidence is in `.private/release/2026-12-09T04-56-04.607Z/report.json`.
