# CreditOS design system — VS-01-UX

Status: implemented for the existing VS-01 screens. Date: 6 December 2026 IST. Functional baseline: `a6e095b`. Scope: presentation of implemented VS-01 functionality; master BRD unchanged. The implementation plan and action inventory are in [VS-01-UX.md](VS-01-UX.md).

## 1. Direction

A compact financial operations workspace with the navigation discipline of Linear, the numerical clarity of Stripe and the record-centric layout of Attio. These are design references, not templates to copy or dependencies on those products.

- Light theme, white surfaces, slate structure and navy primary actions.
- Desktop-first staff workspace; responsive, focused borrower interfaces.
- Persistent case context across documents, financials, credit, matching and CAM.
- High information density through alignment and grouping, not small unreadable text.
- Every visible control either performs an existing action or navigates to an existing view. No decorative search boxes, notification counters, fake filters or calling buttons.
- Preserve uncertainty, evidence provenance, human approval boundaries and replay/live distinctions.

## 2. Implementation stack

| Concern | Implemented decision |
|---|---|
| Framework | Retain installed Next.js 16.5 App Router and React; server components remain the default. |
| Styling | Tailwind CSS v4 with semantic CSS custom properties in `src/app/globals.css`, imported once by the root layout. Pin compatible packages at implementation. |
| Build integration | Follow the installed Next.js CSS guide: Turbopack-compatible Tailwind loader for the current build pipeline. Validate the supported integration before adopting generic PostCSS instructions; no Next.js upgrade is part of UX. |
| Components | Locally owned shadcn/ui primitives, added selectively under `src/components/ui`; no separate hosted UI service. |
| Icons | Named `lucide-react` imports, generally 16px, 1.5–2px stroke. Decorative icons are aria-hidden. |
| Typography | Geist Sans, locally bundled/self-hosted through Next.js font support; system-ui fallback. Geist Mono for operational captions and technical identifiers. No runtime external font request. |
| Composition | Shared server-rendered shell and presentation components; small client boundaries for existing interactive forms/disclosures. |
| Charts | No charts required for the first pass. If later useful, show only actual persisted data with an equivalent table; no invented trends. |
| PDF | Existing standalone CAM/placeholder renderers and approved artifact hashes are outside the styling migration. |

shadcn/ui supplies source-owned components, not a reason to replace current mutations or validation. Do not run a project initializer that overwrites existing configuration or routes. Keep legacy CSS modules working during migration; retire conflicting workbench selectors only with the corresponding page conversion and regression run.

## 3. Tokens

Implement semantic tokens; components must not invent individual colors or spacing scales.

| Token | Value | Role |
|---|---|---|
| `background` | `#F5F7FB` | Workspace canvas |
| `surface` | `#FFFFFF` | Cards, menus, forms |
| `surface-muted` | `#F1F5F9` | Table headers, inset areas |
| `sidebar` | `#F8FAFC` | Persistent staff navigation |
| `foreground` | `#10284D` | Primary text |
| `muted-foreground` | `#52647E` | Secondary text, labels |
| `border` | `#DCE3ED` | Noninteractive surface separation |
| `control-border` | `#7C8CA3` | Controls requiring a distinct boundary |
| `primary` | `#154586` | Navy primary button and emphasis |
| `primary-foreground` | `#FFFFFF` | Text on navy |
| `active-surface` | `#EDF4FF` | Active navigation/tabs |
| `link` / `focus-ring` | `#1760C2` | Links and keyboard focus |
| `success` / surface | `#166534` / `#DCFCE7` | Verified successful operation |
| `warning` / surface | `#92400E` / `#FEF3C7` | Review, stale or blocked state |
| `danger` / surface | `#B91C1C` / `#FEE2E2` | Rejection, failure or destructive action |
| `info` / surface | `#1D4ED8` / `#DBEAFE` | Active processing/information |

Automated WCAG A/AA contrast checks and keyboard/reflow checks are part of `tests/browser/ux.spec.ts`. Design targets: normal text ≥4.5:1, large text and essential control/focus indicators ≥3:1. Do not rely on color alone.

### Type and density

- Body: 14px / 20px, weight 400. Secondary labels: 12px / 16px, weight 500; avoid lower sizes for required reading.
- Main page title: 25–30px / 36px, weight 600. Section heading: 16px / 24px, weight 600.
- Key financial amount: 24px / 32px, weight 600; tabular numerals. Supporting amount: 14px / 20px.
- Spacing: 4, 8, 12, 16, 24, 32px. Staff page padding 24px, reduced to 16px on narrow screens.
- Staff controls: 36px height by default; table rows approximately 40px, expanding for meaningful wrapped content.
- Borrower controls: at least 44px touch targets; labels remain visible above fields.
- Radius: 10–12px controls, 16px cards, 18–22px framed navigation/auth surfaces. Restrained shadows distinguish main panels; nested records use borders without added elevation.
- Horizontal rules and alignment establish hierarchy; avoid excessive nested cards.

### Financial formatting

- INR and period must be visible. Use Indian grouping with explicit `INR`/₹; lakh displays must say lakh or L.
- Treat canonical amounts as decimal strings. Display conversion/rounding never changes stored values or domain calculations. Keep exact INR available alongside compact lakh amounts.
- Right-align numeric table columns; use consistent decimal precision and tabular numerals.
- Ratios show the existing fraction-to-percent or multiple convention, with definitions and periods. Never silently change the formula.
- Unknown is `Unknown` or an em dash with an explanatory label, never zero. Zero remains an actual zero. Negative cash is visibly negative.
- Reviewed, extracted and borrower-declared values have distinct provenance labels. Borrower confirmation is not analyst review.
- A pending/stale analysis is not a current saved snapshot. Do not promote a computed preview into a verified metric card.
- Raw GST variance remains visible after reconciliation; resolved residual is a separate field.
- Indicative finance is not affordability verification, sanction or lender approval.

## 4. Application shell

### Staff

- Sidebar: 232px expanded; CreditOS wordmark; Applications, Leads (admin only), Credit queries (assigned-analyst context), and an account/home link. Show only implemented destinations appropriate to the role.
- Top bar: 56px; breadcrumbs, replay/live environment label, existing staff identity/role and working account navigation. Preserve reachable existing sign-out rather than fabricating an unconnected account menu.
- Page header: title, concise context and contextual existing actions; one primary action at a time where appropriate.
- Main area: flexible, readable width, with two-column content plus a 300–320px task/activity rail when space allows.
- Case header and navigation persist across the existing case subroutes. Active location uses `aria-current`.
- Do not put nested `main` landmarks in shell/page composition. Provide one skip link and one main content target.

### Borrower and invitation

- Separate minimal branded header, no staff sidebar, staff links, task counts or internal risk data.
- Centered readable column, approximately 680–760px maximum, fluid down to 360px.
- One question or confirmation focus at a time, visible progress, document checklist and assistance access.
- Invitation/OTP keeps the generic pre-verification content and no-store/no-referrer behavior.
- Never load third-party analytics or assets on token/OTP pages as part of this phase.

### Responsive behavior

- ≥1280px: full sidebar, overview/content and task rail.
- 1024–1279px: narrower shell; task rail can stack under content.
- 768–1023px: collapsible sidebar using an accessible sheet; do not hide required actions.
- 360–767px: single-column content, stacked cards, wrapping page actions; borrower forms remain full width.
- Dense tables scroll within a labelled container; the whole page should not scroll sideways. IDs/hashes wrap or disclose without losing access to their full values.
- Respect reduced motion. No animation is required to understand a job state.

## 5. Shared components

Add only what the migrated screens use:

- shadcn/ui primitives: Button, Badge, Card, Input, Label, Textarea, native-compatible Select, Checkbox, Table, Alert, Separator, Breadcrumb, Sheet, Dialog/AlertDialog and Skeleton where real loading exists.
- `AppShell`, `PageHeader`, `CaseHeader`, `CaseNavigation`, `ApplicationProgress`.
- `StatusBadge`, `SourceModeBadge`, `ProvenanceLabel`, `MetricCard`, `MoneyValue`, `EmptyState`, `InlineFeedback`.
- `DocumentStatusRow`, `UploadPanel`, `TaskList`, `ActivityTimeline`, `SourceReference`.
- Existing `Upload`, `Command`, `NarrativeEditor`, `ImportLeads`, `Verification`, `Interview` and `BorrowerSignout` remain functional adapters. Restyle/combine their presentation without changing their requests, server actions or guard semantics.

Route navigation uses real links styled as tabs; do not apply ARIA tab roles to links without implementing tab-panel keyboard semantics. Local Overview/Documents panels may use accessible shadcn tabs with a shareable URL query, retaining `/applications/[id]` as the default overview. Financials, Credit review, Lender matching and CAM keep their existing URLs.

## 6. State language and interaction

| Situation | Presentation rule |
|---|---|
| DRAFT / ONBOARDING / COLLECTING | Neutral/current-stage label; no credit-ready implication. |
| QUARANTINED | “Scanning pending”; never show an unsafe download as ready. |
| READY + extraction PENDING | “Scanned · extraction pending”; distinct from parsed/reviewed. |
| PARSED | “Extracted · review required” unless an actual review is recorded. |
| MANUAL_REVIEW / failed job | Warning/error with the existing retry/help path and actual reason. |
| HOLD / REJECTED | Explicit branch state. Do not imply all previous steps are complete from stage index alone. |
| Stale/invalidated approval | Warning, preserved historical version, refresh/review navigation. |
| PASS / FAIL / UNKNOWN policy | Separate textual outcomes. PASS is preliminary matching only. |
| REPLAY_ACCEPTED | Explicit “Replay · no external email”; never style as actual mailbox receipt. |
| ACCEPTED | “Provider accepted”; separate recipient-server delivery and actual receipt verification. |
| UNKNOWN_DELIVERY | Prominent “Do not resend”; retain the real reconciliation path. |
| SUBMITTED | Sent snapshot and existing test-submission meaning; no sanction implication or automatic resubmit. |

Forms retain visible labels, validation messages, name attributes, payload identifiers and optimistic versions. Preserve current accessible action names used by regression tests. Errors stay near the responsible field/action and in an alert; success/progress use an appropriate status region. Busy buttons prevent accidental duplicate interaction without claiming new backend guarantees.

Keyboard users can reach all navigation, sources and actions. Focus is visible and restored after a modal/disclosure. Icons do not replace action text. Do not hide original controls offscreen to satisfy tests while substituting decorative ones.

## 7. Borrower 360 first implementation

Suggested desktop composition:

```text
Sidebar | Applications / Borrower / Overview                  Mode · Account
        | Borrower name   State · Analyst · Version             Real action
        | Actual application progress
        | Overview | Documents | Financials | Credit review | Lender matching | CAM
        | Reviewed financial cards (or explicit missing/stale states)
        | Summary and metadata                 | Next actions / real blockers
        | Current document checklist + upload | Outstanding recorded tasks
        | Borrower declarations               | Activity history
        | Existing source facts and selection controls remain reachable in Documents
```

All content is populated from the current authorized case, existing source facts, documents, analysis snapshots, policy results, findings, approvals, tasks and events. Missing data receives an actionable empty state, not a sample number. Show long identifiers and cryptographic hashes in details rather than as the dominant heading; keep full values accessible.

First-pass financial cards: requested/reviewed amount, reviewed revenue with its fiscal period, indicative funding decision/amount and minimum projected cash. Add raw GST variance only when an actual aligned comparison exists. Clearly label any separately shown borrower declaration. Do not copy the fictional fixture values into presentation code.

Next actions are navigation/organization of existing capabilities: assign analyst, upload/review documents, review source facts, open financial assumptions/recalculation, resolve a material query, inspect matching, review CAM or reconcile delivery. Use existing server authority for eligibility; a presentation heuristic must not grant approval or auto-run a mutation.

## 8. Verification

After each frontend increment, run the unchanged functional regression suite and appropriate type/build checks. Validate styling through an actual compiled CSS response and computed styles, not only a successful dependency install. Add focused visual/accessibility checks without weakening acceptance assertions.

Review desktop 1440px and 1280px, tablet 1024px, and borrower/mobile 390px and 360px. Test keyboard navigation, zoom/reflow, long names/IDs, unknown data, failed/stale jobs, permission differences and both replay and live labels. Approved PDF bytes, financial arithmetic, event/outbox semantics, database schemas and API contracts must remain unchanged.

References checked for the proposed integration: installed `node_modules/next/dist/docs/app/getting-started/css.md`, [Tailwind Next.js guide](https://tailwindcss.com/docs/installation/framework-guides/nextjs), [shadcn/ui Next.js setup](https://ui.shadcn.com/docs/installation/next), [Next.js fonts](https://nextjs.org/docs/app/getting-started/fonts) and [Lucide React](https://lucide.dev/guide/react). Exact compatible dependency versions will be recorded when implementation starts.

## 9. Implementation notes

Tailwind CSS and its Turbopack loader are pinned to 4.3.5; Geist 1.9.2 is bundled locally; Lucide React is pinned to 1.88.0. Source-owned shadcn/ui Button/Card primitives use CVA, clsx, tailwind-merge and Radix Slot. Existing labelled native inputs, selects, checkboxes and file controls retain their form contracts. See [third-party notices](THIRD_PARTY_NOTICES.md).

The staff sidebar uses a nonmodal disclosure at compact widths with `aria-expanded`, a controlled navigation region and Escape-to-close/focus restoration. It does not trap focus. Case destinations are real route/section links with `aria-current`; Documents uses the shareable `#documents` anchor and stays available on Overview so existing intake actions remain directly reachable. Top navigation and case destinations stay visible while scrolling. Borrower and invitation pages have a separate minimal shell.

Financial cards use the existing current/pinned saved snapshot. The application metadata fallback is labelled separately and is used only when no saved snapshot exists. Exact decimal strings are grouped without conversion to floating-point numbers. Document badges distinguish scan/extraction states from a source-hash-bound analyst review. Open recorded tasks, unresolved findings and actual events populate the work rail.

No database, domain, adapter, worker, authentication or HTTP contract changes are part of this phase. No PDF renderer changes are included. The full verification record is in [VS-01-UX.md](VS-01-UX.md).

## Predixion visual refinement — 7 December 2026

The supplied Predixion screenshot is a visual reference, not a source of product functionality or claims. Refresh the existing screens with deep navy `#10284D`, action blue `#154586`, link blue `#1760C2`, pale blue active pills, opaque white cards, subtle grid/blue ambient canvas, larger corner radii and restrained elevation. Retain Geist Sans, add locally bundled Geist Mono for uppercase operational captions/identifiers. Controls retain at least 3:1 boundaries and visible focus; normal text retains AA contrast.

Keep the compact sidebar, give the top navigation a framed white surface, use rounded active tabs and financial summary accents, and bring tables/forms into the same system. Invitation is the first detailed example: compact compose panel beside actual invitation/delivery history at desktop widths, stacked on mobile; shorter resizable consent text area and quieter secondary revoke actions. Do not add the reference website's decorative calls, charts, scoring, cross-sell/collection tabs or unimplemented capabilities. No API, authorization, validation, database, email or voice changes are in scope. Run the full regression and existing accessibility/reflow checks after the presentation batch and visually inspect desktop/mobile screens.

## Connected borrower profile

Use the existing navy/blue palette in a single-column mobile journey. Link personal PAN identity to the GST trade name visually, retain a distinct synthetic-source caption, and show registration/partners only for the selected constitution. Save each logical section once; collapse completed sections into a readable edit summary. Pair received/processing/team-review statuses with text, preserve document references, and make sourced borrower corrections distinct from technical team review. Callback and review actions remain clear while documents process. Use 16px inputs, 44px touch targets, zero page overflow at 360px/390px/200% zoom, sufficient text contrast and explicit accessible labels on selects/textareas. Geolocation always has a manual fallback.
