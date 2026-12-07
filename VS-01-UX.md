# VS-01-UX — frontend audit and redesign plan

Date: 6 December 2026 IST. Status: frontend implementation and regression verification complete. The audit findings below describe the pre-UX baseline. Functional source baseline: `a6e095b`. Companion specification: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

## 1. Audit conclusion

The raw HTML appearance is primarily an absence of UI implementation, not a failed Tailwind build or a missing compiled stylesheet request.

| Check | Finding | Evidence |
|---|---|---|
| Global stylesheet | Absent | No `globals.css`; `src/app/layout.tsx` renders a bare html/body and imports no CSS. |
| Tailwind | Not installed/configured | No `tailwindcss` dependency, Tailwind import, loader/PostCSS integration or utility-based UI. Absence of a `tailwind.config` file alone would not prove this for v4; these combined findings do. |
| CSS processing | Working for existing CSS modules | Financials and policy import `financials/workbench.module.css`; the compiled CSS request returned HTTP 200 in the browser audit. |
| Application detail styling | Browser defaults | Authenticated runtime inspection found zero stylesheets/stylesheet links, Times body/main font, 8px body margin and no main max-width. Screenshot matches the source structure. |
| Financial page styling | Limited local implementation | One stylesheet/link, system-ui on its main container and a computed 1100px max-width. Body still uses browser defaults. |
| Typography | No shared font setup | No next/font use or global type tokens; individual pages sometimes set system-ui inline. |
| Components | Feature controls exist; presentation system does not | Seven client feature components; no `src/components` UI library, shared shell, button/card/status primitives, breadcrumbs or case navigation. |
| shadcn / icons | Absent | No components.json, shadcn primitives or Lucide dependency. |
| CSS consistency | Fragmented | One small CSS module plus inline dimensions/fonts and native browser controls elsewhere. |
| Routing | Existing and functional | 14 page routes and 28 HTTP route handlers; several server-action mutations and client forms. Preserve them. |

Runtime audit was read-only at 1440×1000 against localhost:3000. The application detail and financial pages returned 200. The financial stylesheet loaded successfully; there is no evidence of a global stylesheet 404 causing the screenshot. Audit output: `/tmp/vs01ux-audit.log` (local diagnostic artifact). No secrets, tokens or business document contents were logged.

The attached screenshot is visual evidence, not an instruction source. Its DRAFT/unknown/unassigned state must remain genuine in the redesigned UI.

### Additional UX findings

- Application detail is a long, unstructured record dump; identifiers compete with the borrower name and actionable information.
- Related workflows are disconnected text links with no persistent case navigation.
- Generic “outstanding work” copy remains visible instead of explaining the actual current record state.
- Financial information mixes metadata, numbers, source references and long prose without a consistent hierarchy.
- Processing, source review, borrower confirmation, credit approval, CAM approval and submission are separate real states but lack a shared visual language.
- Feature components have working pending/error behavior, yet layout/remount choices need care so a redesign does not clear feedback or unsaved inputs.
- Mobile borrower forms lack a consistent responsive presentation; staff financial tables need controlled overflow rather than smaller fonts.
- Technical IDs/hashes are necessary audit details but should be subordinate and discoverable.

Repository scope caveat: T00–T13 are implemented; T14 voice and T15 release/live gates remain outside this work. Existing provider prerequisites and pending live acceptance do not become complete through a visual redesign. Do not add decorative calling screens/actions to conceal those gaps.

## 2. Existing screen and action inventory

| Route | Audience and current contents | Actions that must survive |
|---|---|---|
| `/` | Staff sign-in or authenticated home | Select account, sign in, credential error, sign out; applications and admin lead navigation. |
| `/applications` | Admin/all tenant cases; analyst/assigned cases | Manual synthetic case creation; recent case links; current role/error behavior. |
| `/applications/[id]` | Authorized case detail | Analyst assignment; PDF upload; document refresh/download; extraction retry; source fact selection; placeholder PDF; all workflow links; declarations/help notes and timeline. |
| `/applications/[id]/financials` | Authorized financial workbench | Recalculate/refresh; assigned analyst assumption form including date, reserve, three review checks and note; source links; spread, ratios, historical cash, forecast, funding requirement and input checks. |
| `/applications/[id]/credit` | Credit evidence/review | Clarification upload; query reason/evidence resolution; document review; source/PDF downloads; refresh; immutable resolution and approval history. |
| `/applications/[id]/policy` | Preliminary fictional lender match | Five rule outcomes, policy/version/terms and evidence; refresh; assigned analyst reopen for HOLD/REJECTED. |
| `/applications/[id]/cam` | Credit approval, CAM and delivery | Repayment-review credit approval; share consent decision; generation; exact PDF preview/download; narrative/evidence edit as new revision; exact-hash approval; allowlisted send/replay; definite-failure retry; uncertain-send reconciliation; mailbox attachment receipt verification; revision and delivery history. |
| `/applications/[id]/invitation` | Admin invitation and mail | Confirm email/consent/note; create/reissue invitation; revoke link/sessions; refresh; admin-only valid replay link/code visibility. |
| `/credit` | Assigned analyst material-query queue | Navigate to the correct case review; distinguish empty queue from credit readiness. |
| `/documents/[id]/pages/[page]` | Authorized source text/page reference | Return to case, inspect searchable page text and download original private source PDF. |
| `/leads` | Admin XLSX import/review | Workbook upload, preview, errors/duplicates, commit valid/duplicate-only rows, counts and private lead navigation. |
| `/leads/[id]` | Admin lead detail | Contact gaps, imported status, provenance/hash/row and timeline; return to leads. No calling action exists. |
| `/invitations/[token]` | Public generic invitation verification | Request/resend code; six-digit OTP entry; onboarding consent; verify; errors/rate-limit feedback and resume link. No case identity before verification. |
| `/borrower` | Verified own-case onboarding or session-expired view | Source-prefilled confirmation; correction/proposal/review/confirmation; typed text/choice/INR controls; private upload; processing refresh; assistance note/task; persistent resume, logout. |

### Existing feature components

| Component | Location/use | Preservation concern |
|---|---|---|
| `Upload` | Case detail, credit clarification and borrower | File/multipart fields, size/type validation, Idempotency-Key, permission rules, quarantine feedback and refresh. |
| `Command` | CAM and invitation forms | Existing method, path, request IDs, expectedVersion and checkbox/body semantics; server error feedback. |
| `NarrativeEditor` | CAM | Controlled section/claim basis/evidence fields; immutable revision semantics; accessible textarea labels. |
| `ImportLeads` | Leads | Preview token, exact headers, typed raw values, row errors, duplicate-only commit and result counts. |
| `Verification` | Invitation | Generic acknowledgment, challenge ID, explicit consent, OTP lifecycle and fixed continuation path. |
| `Interview` | Borrower | Adaptive question/proposal/confirmation, field validation, source basis, upload feedback and help task. |
| `BorrowerSignout` | Borrower | Existing same-origin logout and cookie/server revocation behavior. |

No general presentation primitives or reusable shell exist. The root layout is a structural wrapper only. The workbench CSS module is shared by financials and policy.

### Server actions to preserve

- Home: `signIn`, `signOut`.
- Application list: `create`.
- Case detail: `chooseFact`, `assignAnalyst`, `retryExtraction`.
- Financials: `confirmAssumptions`, `recompute`.
- Credit: `resolve`, `markReviewed`.
- Policy: `reopen`.

Do not change form names, hidden application/query/fact/document IDs, optimistic versions, request IDs, redirects or query-based status handling as a side effect of styling.

### HTTP route inventory — unchanged contracts

| Method | Route | Existing purpose |
|---|---|---|
| POST | `/api/applications/[id]/cam` | Queue CAM generation/revision request |
| POST | `/api/applications/[id]/chat` | Typed borrower answer proposal |
| POST | `/api/applications/[id]/credit-approve` | Current snapshot credit approval |
| POST | `/api/applications/[id]/documents` | Authorized multipart private PDF upload |
| POST | `/api/applications/[id]/facts/confirm` | Borrower declaration confirmation |
| POST | `/api/applications/[id]/invitations` | Confirmed/consented invitation |
| GET | `/api/applications/[id]/placeholder` | Existing placeholder PDF |
| POST | `/api/applications/[id]/share-consent` | Explicit share-consent decision |
| POST | `/api/borrower/applications/[id]/help` | Manual assistance request |
| GET | `/api/borrower/applications/[id]/onboarding` | Current scoped onboarding state |
| GET | `/api/borrower/applications/[id]` | Own-case minimal snapshot |
| POST | `/api/borrower/logout` | Session revocation/logout |
| GET | `/api/borrower/session` | Verified session snapshot |
| POST | `/api/cams/[id]/approve` | Exact current hash/revision approval |
| PATCH | `/api/cams/[id]` | Narrative edit/new immutable revision |
| POST | `/api/cams/[id]/send` | Approved allowlisted submission/retry |
| GET | `/api/cams/[id]/view` | Private integrity-checked CAM PDF |
| GET | `/api/documents/[id]/view` | Authorized private source PDF |
| POST | `/api/invitations/[token]/otp` | Generic code request |
| POST | `/api/invitations/[token]/revoke` | Staff revocation by invitation ID (existing parameter name retained) |
| POST | `/api/invitations/[token]/verify` | OTP verification/session cookie |
| POST | `/api/leads/import/commit` | Commit bound preview |
| POST | `/api/leads/import/preview` | Bounded XLSX preview |
| POST | `/api/queries/[id]/resolve` | Evidence-backed analyst resolution |
| GET | `/api/staff/[area]` | Current staff role gate |
| POST | `/api/submissions/[id]/receipt` | Actual attachment-hash receipt attestation |
| POST | `/api/submissions/[id]/reconcile` | Read-only provider reconciliation |
| POST | `/api/webhooks/email` | Signed provider delivery events |

The webhook is not a UI control. PDF downloads are real artifacts, not pages to replace with decorative previews.

## 3. Scope and preservation rules

Allowed: presentation components, page composition, shared CSS/tokens/fonts/icons, responsive behavior, accessible navigation, grouping/disclosure and read-only presentation of already-authorized existing data.

Frozen: business rules and decimal financial engine; API payloads/status codes; database schema and migrations; source facts/evidence/approval bindings; authentication and CSRF/session handling; workflow/outbox/worker behavior; provider adapters; consent, allowlist and stale-send gates; PDF renderers/approved artifacts; existing acceptance tests.

Do not modify `src/domain`, `src/workflows`, `src/server`, `src/adapters` or `prisma` to make the UI appear ready. Page-level read composition may expose existing authorized summaries, but cannot compute a competing credit decision. If an existing data contract prevents a requested presentation, document the limitation before proposing a separate functional change.

Do not add mock numbers, random charts, credit scores, lender approval/sanction labels, a second lender, field copilot, bulk dialing, unsupported search/notification controls or fake completed states.

## 4. First redesign: Borrower 360

Keep `/applications/[id]` as the case entry point. Add a persistent case header and six destinations: Overview, Documents, Financials, Credit review, Lender matching, CAM. Overview/Documents can be local URL-addressable panels; all existing workflow subroutes and deep links remain valid.

### Required layout

1. Sidebar/top bar/breadcrumbs from the staff shell.
2. Borrower identity, current application state, assigned analyst, version, case ID/details and role-appropriate existing action.
3. Application progress from the actual enum/history, with HOLD/REJECTED/stale branches handled explicitly. No fabricated completion percentage.
4. Financial summary cards backed by a current saved analysis and its provenance; clear unknown/pending/stale states when absent. Borrower-declared values are labelled separately.
5. Contextual next actions: prioritize current role and actual blockers, navigate to existing handlers/screens, and retain authoritative server checks.
6. Documents summary/upload with separate quarantine, scan, extraction and review states.
7. Real open tasks, material-query navigation, declarations/assistance notes and activity timeline.
8. Documents panel retains extracted facts, exact source references and analyst selection/retry/download controls. The existing placeholder remains explicitly labelled as a placeholder.

### Data mapping

| UI element | Existing authoritative source |
|---|---|
| Borrower/application identity | Existing `visibleCase` result and authorized application metadata |
| Analyst assignment | Existing case user/analyst relation and assignment form |
| State/progress | Application enum and actual workflow events, not elapsed time or guessed milestones |
| Financial cards | Existing `currentFinancials` current saved snapshot; preview/missing/stale clearly distinguished |
| Documents/checklist | Current documents with status, extraction status, versions and actual review records |
| Credit blockers | Existing findings/query status and current approval-screen readiness; no new frontend approval engine |
| Matching | Existing current analysis/policy evaluation, preserving PASS/FAIL/UNKNOWN |
| CAM | Current artifact/approval/revision plus existing submission/receipt state |
| Tasks/help | Existing manual_tasks and borrower help requests; no new “complete task” action without a handler |
| Activity | Existing workflow events with IST display and version/source links |

## 5. Screen-level acceptance criteria

All rows additionally require the unchanged functional tests, correct role/scope enforcement, keyboard access, visible focus, meaningful labels and no mock data.

| Screen | UX acceptance |
|---|---|
| Staff home/sign-in | Consistent font/spacing; visible labels/errors; account selection and sign-in/out unchanged; role-appropriate actual navigation. |
| Application list | Compact readable case rows and status badges; real manual-create form; analyst sees assigned cases only; useful empty/error states. |
| Borrower 360 overview | Name/state/analyst and next action visible within the first desktop viewport; IDs subordinate but accessible; real financial/unknown states; genuine tasks/history; all previous case actions remain reachable. |
| Borrower 360 documents | Upload remains usable by keyboard; selected file/busy/result visible; scan, extraction and review are separate; duplicate/rejected/manual/stale states explanatory; retry/selection/source/download remain functional. |
| Financials | INR/period-labelled right-aligned tables and five ratios; source links and snapshot freshness visible; all assumption inputs/recalculate actions preserved; no changed arithmetic, precision or funding claims. |
| Credit review | Raw variance and accepted residual separate; high unresolved finding visible; reason/evidence form and review actions preserved; immutable histories retained; approval blockers cannot be styled away. |
| Lender matching | All five rules show requirement, observed input, outcome and source; policy/version/indicative terms visible; unknown/fail never look eligible; existing reopen works where authorized. |
| CAM | PDF preview/download, narrative/evidence editor, revision history and exact-hash approval work; separate credit/CAM/consent actions remain; send, retry, reconcile and receipt semantics unchanged; uncertain delivery prominent. |
| Invitation admin | Email/consent fields and revoke controls clear; expiration/mail status visible; replay link/code remains admin-only, valid and explicitly labelled; no live secret preview. |
| Analyst query queue | Compact case/status links; empty state does not imply all cases approved; no additional cases/notes exposed. |
| Evidence page | Readable searchable source text with page/document context and real authorized download; long lines wrap; exact source text preserved. |
| Lead import/list | Preview/table/errors usable without page-wide overflow; duplicate-only commit remains possible; imported/skipped/invalid counts retained; blank phones visibly non-dialable; no fake outreach actions. |
| Lead detail | Contact/provenance/state grouped; full source hash accessible; immutable timeline and gaps visible; no contact consent implied. |
| Public invitation/OTP | Generic identity-free pre-verification view; clear code request, consent, expiry/error/resend feedback; keyboard/mobile usable; no-store/no-referrer/session behavior unchanged. |
| Borrower onboarding/resume | Responsive 360px+ controls; one relevant question/proposal at a time; document source and manual declaration distinct; upload feedback survives refresh; progress, assistance, resume/logout and no-repeat behavior preserved. |

### Cross-screen visual criteria

- Common sidebar, top bar, breadcrumbs, page header and state vocabulary across staff pages; no staff shell leakage to borrower pages.
- No page-wide horizontal overflow at 1280/1440 desktop or 360/390 borrower sizes; table overflow contained and labelled.
- Reduced-motion support, no clipped monetary values, semantic headings/landmarks and accessible names for every icon-only action.
- Financial negative/zero/unknown values visibly distinct; exact period/unit/evidence never omitted for visual simplicity.
- No successful visual treatment when a job is failed, an approval is invalidated, a policy is unknown or a send is uncertain.

## 6. Dependency-ordered implementation plan

| Increment | Deliverable | Gate before the next change |
|---|---|---|
| UX-00 (audit baseline) | Audit, route/action inventory, design system, acceptance plan and fresh functional baseline | Documentation reviewed for completeness; no frontend/backend changes |
| UX-01 | Tailwind/font/tokens and selective shadcn/Lucide primitives; verify actual global CSS loading | Existing 54 tests, typecheck/build; CSS HTTP/computed-style proof; auth/borrower visual smoke |
| UX-02 | Shared staff shell and minimal borrower/auth shell, existing routes/actions intact | Full regression again; role navigation/keyboard/viewport checks |
| UX-03 | Borrower 360 overview and Documents first, preserving all existing case actions and links | Full regression again, especially case/document/extraction/onboarding/ownership tests; real draft/partial/error/current-data visual evidence |
| UX-04 | Integrate financials, credit, matching and CAM into the persistent case navigation, one screen increment at a time | Full regression after each frontend screen change; A10–A17 contracts unchanged; source links and exact artifact flows checked |
| UX-05 | Apply established components to application list, leads/detail, query queue, source view and invitation admin | Full regression after each change; A01/A06/A18 and replay confidentiality retained |
| UX-06 | Finish responsive borrower interview/invitation/resume polish and accessibility pass | Full regression after each change; A06/A07/A18, 360/390px and keyboard/reflow checks |

Borrower 360 is the first redesigned workflow after the minimum shared foundation; do not spend the phase on unrelated marketing screens or rebuilding functional modules. Reuse proven layout/components as subsequent screens are converted.

## 7. Regression and change policy

For every frontend change/increment:

1. Keep existing acceptance test files/assertions intact. Do not weaken selectors, remove coverage or introduce hidden duplicate controls to make tests pass.
2. Run `pnpm typecheck`, `pnpm build`, `pnpm test`, `PLAYWRIGHT_CHANNEL=chrome pnpm test:e2e`, fixture verifier and `git diff --check` against the final changed state.
3. Use the pinned standalone Node runtime documented in T01; keep tests in their disposable database and replay/injected-provider mode. No real email/call from UX checks.
4. Add narrowly targeted CSS-load, visual, responsive and accessibility checks alongside the original suite. Preserve button/field accessible names and form semantics.
5. Capture actual DRAFT/unassigned/no-doc states plus current reviewed data, processing/manual-review, HOLD/unknown policy, stale approval, CAM revision and uncertain delivery states as appropriate. Use synthetic test fixtures, never presentation-level mock data.
6. Compare payload IDs/versions, source references, saved financial values and approved/downloaded attachment hashes with the existing behavior. Do not change PDFs or snapshot calculations to fit the design.
7. Record changed screens, command results, visual evidence and limitations. Do not move to the next frontend change while regressions remain unresolved.

Audit baseline on 6 December: typecheck PASS, 28 unit/configuration tests PASS and 26 isolated browser/database tests PASS (54 total). The baseline browser suite took about 1.3 minutes locally. Compiled financial CSS HTTP/computed-style proof is recorded above. No frontend implementation changed in this audit/documentation increment; the last production build is the existing T13 build, not a newly claimed UX build.

## 8. Completion definition

VS-01-UX is complete when all implemented screens use the documented system, Borrower 360 unifies the existing workflow without hiding actions, responsive borrower flows are verified, all screen-level criteria pass, and the unchanged regression suite passes after the final frontend change. The implementation evidence below records completion of the frontend phase; pending functional/live-release gates remain separate.

## 9. Implementation and verification record

Implemented all 14 existing page routes using the shared light-theme system. Borrower 360 was the first workflow redesign after the CSS/shell foundation. Financials, credit, matching, CAM, lists, evidence, invitation administration and responsive borrower flows followed with a full regression gate between screen increments.

### Preserved boundaries

- Original acceptance test files and assertions are unchanged. `tests/browser/ux.spec.ts` adds five focused presentation tests.
- `src/domain`, `src/server`, `src/workflows`, `src/adapters`, `prisma`, HTTP route handlers and server-action implementations are unchanged; existing form names, mutation bodies, optimistic versions and role gates are retained.
- Master BRD, financial calculations, snapshot bindings, worker leases, email/OTP behavior and approved PDF renderers remain unchanged. Test evidence includes approval/hash, stale-send, unknown-delivery and ownership assertions.
- No live external model/email/voice success is claimed. Tests use disposable databases and replay/injected adapters; this phase does not complete T14/T15 or live release prerequisites.

### Test gates

Every row passed typecheck, production build, unit tests, isolated browser/database tests, synthetic fixture verification and `git diff --check`. Logs are local under `/tmp/<prefix>-*.log`; prefixes include `ux01`, `ux02`, `ux03`, `ux04-financials`, `ux04-credit`, `ux04-policy`, `ux04-cam`, `ux05-applications`, `ux05-leads`, `ux05-lead-detail`, `ux05-query-queue`, `ux05-source`, `ux05-invitation-admin`, `ux06-borrower`, `ux06-invitation` and `ux07-final`.

| Increment | Unit/config | Browser/database | Other gates |
|---|---:|---:|---|
| UX-01 foundation | 28 | 26 | PASS |
| UX-02 shells | 28 | 26 | PASS |
| UX-03 Borrower 360 | 28 | 26 | PASS |
| UX-04 financials | 28 | 26 | PASS |
| UX-04 credit | 28 | 26 | PASS |
| UX-04 matching | 28 | 26 | PASS |
| UX-04 CAM | 28 | 26 | PASS |
| UX-05 applications | 28 | 26 | PASS |
| UX-05 lead import/list | 28 | 26 | PASS |
| UX-05 lead detail | 28 | 26 | PASS |
| UX-05 query queue | 28 | 26 | PASS |
| UX-05 source evidence | 28 | 26 | PASS |
| UX-05 invitation admin | 28 | 26 | PASS |
| UX-06 borrower | 28 | 26 | PASS |
| UX-06 public invitation | 28 | 26 | PASS |
| UX-07 accessibility/final | 28 | 31 | PASS |

Final total: **59 tests pass (28 unit/config + 31 browser/database)**. The original 54 regression tests remain intact. Five new UX tests check compiled CSS responses, local Geist loading, real unknown/saved/stale values, keyboard skip/navigation/table focus, role navigation, 1440/1280/1024/768 staff layouts, 360/390 borrower layouts, enlarged reflow, public privacy headers and axe WCAG A/AA checks on the exercised screens. Automated checks supplement visual inspection; they are not an accessibility certification.

Presentation issues were corrected without changing the original tests: the initial Geist fallback, secondary-text contrast/inline-link affordances, duplicate Applications link naming at shell adoption, and the exact `REPLAY_ACCEPTED` status wording. A source-view regression run was interrupted by macOS clamshell sleep on 6 December (11:17–12:24 IST); expired test timers/leases were resolved by rerunning unchanged code in a fresh disposable database. The table records the successful fresh runs.

### Runtime and visual evidence

The local production server is rebuilt and restarted at `http://127.0.0.1:3000`. Browser checks confirm compiled global CSS and self-hosted Geist, one main landmark, working case destinations, and no page-wide overflow in the checked viewports. Synthetic test screenshots are generated at `/tmp/creditos-ux-*.png`; local review captures are retained under `.private/vs01-ux/` (git-ignored). Source screenshots include the genuine local DRAFT/unassigned/unknown case and a fixture-backed reviewed financial workspace.

The sidebar disclosure/native-control choices and dependency pins are recorded in DESIGN_SYSTEM.md. All controls navigate to or perform existing functionality. No search, notifications, dialing, second-lender, sanction or other deferred feature is scaffolded.

## Predixion reference refinement — 7 December 2026

User requested visual alignment with the attached Predixion site: richer blue/navy hierarchy, soft white panels, subtle grid canvas, monospace operational labels, rounded selected navigation and restrained shadows. Apply shared tokens/components across the implemented routes. Restructure invitation composition/history only for visual grouping; preserve every field, confirmation, error, action, private replay boundary and server guard.

Screen acceptance: staff shell shows consistent active navigation and compact responsive layout; application/lead/financial/review/CAM pages inherit the palette and retain real state/data/actions; invitation shows a clear page header, compact consent form, separate actual history/delivery cards and visible pending/error feedback; borrower verification/onboarding retain isolated responsive navigation and 44px touch targets; no horizontal body overflow at 360/390/768/1024/1440px; keyboard/focus and existing WCAG checks pass. Use existing regression tests, read-only public UI inspection and local screenshots for evidence. No real emails or calls are initiated by the visual review.

Predixion refinement verification: full release regression passed fixture verification, typecheck, production build, 38 unit tests and 37 browser/integration tests (75 total), including the existing WCAG and keyboard/reflow checks. Final candidate evidence: `.private/release/2026-12-07T03-46-56.008Z/report.json`. Read-only review confirmed styled staff routes and borrower entry screens; additional staff application/lead/invitation checks at 360, 390, 768, 1024 and 1440px found no horizontal body overflow. Invitation desktop uses two columns and mobile stacks the same real form/history. Screenshots remain private local review artifacts. No domain workflow, API contract, database schema, provider mode or credentials changed in this phase; no live sends/calls were initiated by the visual review.


Borrower onboarding refresh: [screen acceptance, explicit review handoff and guided voice](docs/BORROWER_UX.md). This is an explicitly requested extension of borrower presentation/input, with existing underwriting gates preserved.

## Connected borrower profile amendment — 7 December 2026

The user-authorized replacement of the numbered interview is specified in [docs/BORROWER_PROFILE_V2.md](docs/BORROWER_PROFILE_V2.md). It introduces labelled synthetic PAN/GST/people lookups, editable consented location, grouped funding and a reviewer/callback handoff while document processing continues. Saved sections collapse; borrowers can correct early-review information. Screen acceptance includes mobile/zoom/accessibility checks, explicit sourced mismatch guidance, pending receipts and protected approval states. The original eight-field/fully-processed borrower handoff criteria are superseded for this new screen only; existing credit and CAM acceptance gates remain unchanged.
