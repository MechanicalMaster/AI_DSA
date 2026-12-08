# UX specification | release 02
## Design contract
Extend VS-01-UX if present; audit CSS loading and existing components before adding routes. Professional light enterprise layout, navy/slate accents, compact readable tables, semantic status labels, no decorative gradients. Reuse established font (otherwise Geist/Inter), 4/8 spacing system, 12–14px secondary labels, 14–16px body, 24–28px page title, visible focus, accessible contrast, native semantic controls wrapped in consistent components. Desktop 1440/1280; tablet 768; mobile 390/360. No horizontal overflow except scrollable financial matrices; sticky actions must not obscure content. Every action wired to backend; skeleton, empty, error, retry, pending, disabled with reason; no fake counts. Use INR scale and FY periods, timestamps Asia/Kolkata. Do not show internal risk or ranking to borrower. Test screenshots desktop/mobile and keyboard navigation; UI review is mandatory, not post-release polish.

## Screen map
| Route concept | Layout / key actions | State and acceptance |
|---|---|---|
| Borrower invite / OTP | centered secure form, language, resend, privacy notice | expired/revoked/incorrect codes; no sensitive data before verify |
| Borrower conversation | mobile-first header: business, progress, language/help; chat timeline; contextual card; sticky text/mic/send/stop; desktop max-width ~760 | text/voice toggle, transcript correction, processing, upload, review, resume; no internal risk, focus moves to new control without trap |
| Borrower document-first | upload card, existing status list, source-confirmation chips, pending requirements | uploading/scanning/parsing/failed/accepted; no success before backend confirmation |
| Borrower help | callback/visit sheet, preferred window, note, confirmation | same case; status and scheduled time; cancel/reschedule via supported staff flow |
| Appointments staff | sidebar entry; filter status/date/user; compact list and detail drawer; assign staff/time | requested, scheduled, cancelled, completed; overlap/error; manual assignment only |
| Field briefing | mobile header borrower/visit; prior known facts and gaps; documents, goals, consent CTA | assigned user only; no duplicate requests for reviewed facts |
| Field live | sticky top timer/recording state; transcript scroll with partial vs final; suggestion card with reason/source; captured facts drawer; bottom pause, photo, GPS, end; earphone toggle | explicit consent, denial/manual notes, reconnect gap, route loss, stop, provider error; screen remains usable |
| Field report | editable sections summary, financing hypothesis, fact proposals, conflicts, photos, open questions; compare source evidence; publish | draft/processing/failure/published; edit reason; no analyst approval by executive |
| Borrower 360 | timeline tabs: calls, DIY, visits; facts provenance, competing assertions, next action | real event IDs, timestamps and reviewer; no destructive overwrite |
| Lenders admin | two profile cards/list, product terms editor, policy versions/history | draft vs active explicit; no live lender claims; publish confirmation and review note |
| Policy rule builder | rows field/operator/value/unit/type/evidence/reason, add/delete, test preview, publish | inline validation, date conflict, draft not active, immutable history |
| Lender matches | application header, requested amount, analysis freshness, two columns with status/cost/terms; matrix per rule with source drawer, requirements and deviations | incomplete, fail, exception, eligible-for-review; stale badge; compare common terms only; payout internal separate |
| Deviation review | rule result, actual vs threshold, cited rationale, approve exception request/reject and reason | no hard-rule override control; pending exception label; default blocked |
| Per-lender CAM/submission | existing CAM workbench with lender selector, independent progress and consent/approval/manifest | selected vs approved vs sent; actual email failure/unknown delivery; no duplicate resend |

## Wireframes (layout contract, not literal styling)
```text
BORROWER MOBILE                 FIELD MOBILE
[Business] [Hindi/EN] [Help]    [Shree Electricals] [00:43 ●]
[Progress 3/5]                 [Pause] [End]
Assistant: purpose?            Transcript (live/final)
[Inventory] [Receivables]      Merchant: CC fully utilised...
[Other]                        ─────────────────────
You: Inventory                 NEXT QUESTION
[Confirm INR 30,00,000]        How much stock / cash recovery?
[Source: your statement]       [Why] [Asked] [Dismiss]
[Upload PDF]                   [Earphone OFF] [Facts 3]
[Text...][Mic][Send/Stop]       [Photo] [GPS] [Notes]
```
```text
LENDER MATCH DESKTOP
Application / Shree Electricals   Analysis v3 • current
Requested ₹30L | 180 days         [Refresh]
                     Bank A                NBFC B
Status               Eligible for review   Exception required
Cost                 ₹...                  ₹... (not ranked)
Bureau               —                     UNKNOWN / evidence
Debt/equity 1.044    PASS ≤2               DEVIATION ≤1.0
[Evidence]           [Select]              [Review deviation]
Requirements         One shared list with requesting lender labels
[Bank A package status]   [NBFC B package status]
```
## Interaction standards
Voice never starts automatically; show language and mic permission, transcript preview, stop playback, text fallback. Live visit uses visibly distinct recording and listening indicators; no surprise TTS. Show actual unknowns as “Not available”, not zero. Evidence drawer shows doc page or transcript timestamp, source type and review state. Mobile comparison can switch lender cards then show per-rule stacked rows. All changes to policy/approval/consent show actor/time. Button disabled states explain prerequisite. No unsupported speaker routing controls advertised as working. Use accessible labels and status announcements for asynchronous work.
