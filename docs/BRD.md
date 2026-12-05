# CreditOS — AI-native SME credit origination
## Business requirements document | v1.0 | 5 December 2026

**Status:** MVP implementation baseline, subject to the explicitly listed assumptions.  
**Purpose:** Demonstrate an end-to-end DSA workflow from an imported cold lead to lender submission, credit query resolution and simulated disbursement.  
**Audience:** Product, engineering, design, credit operations and demo reviewers.

## 1. Product vision and scope

The platform converts an existing business lead into a credit-ready application through AI-led engagement, adaptive borrower onboarding, assisted field visits, incremental document analysis, cash flow forecasting, human-reviewed credit assessment and lender-specific CAM generation. The DSA prepares and distributes credit applications; the regulated lender retains independent underwriting and sanction authority.

The primary experience is a self-service digital journey. Physical assistance is available on request, and both routes share the same borrower record. The product must demonstrate intelligence that persists across the journey, rather than a series of independent chatbots.

### 1.1 Scope decisions

| Area | MVP decision |
|---|---|
| Lead sourcing | Excel import only; no web enrichment, campaign segmentation or market discovery |
| Outbound engagement | Actual telephone call, English/Hindi, generic FAQ, intent detection, callback scheduling |
| Conversion | Email secure DIY link first; appointment if customer prefers assistance |
| Borrower UX | Conversational voice/text with dynamic UI, document-first option, OTP, resume, assistance |
| Field UX | Live transcript, suggested questions on screen, optional private earphone playback, photos, GPS, multiple meetings |
| Financing assessment | Historical and projected cash flow, 180 days, historical data baseline, three scenarios, editable assumptions |
| Documents | Broad document support, incremental processing, versioning, multiple entities, secure upload link |
| Credit review | AI flags, human disposition, approval gates, multiple analyst users |
| External data | No live bureau/GST/AA integrations; synthetic bureau PDF and mock bureau API only |
| Lenders | Two fictional lenders, one product configuration per lender initially; manual rule builder; no conditional rule trees |
| CAM | Two distinct PDF reference templates; AI mapping; section editor; PDF export with evidence references |
| Closure | Actual test email submission and inbound query processing, analyst approval, sanction letter extraction, acceptance link, simulated disbursement |

### 1.2 Out of scope

Lead enrichment, segmented campaigns, territory routing, micro-anchor acquisition, advanced lead queue ranking, offline field synchronization, dynamic field questionnaire, password-protected document extraction, business benefit calculator, live external financial/KYC APIs, multiple products under the same lender, complex conditional rules, loan servicing, collections and repeat financing. Production telemarketing and real borrower data are outside the demonstration environment.

### 1.3 Assumptions requiring confirmation (not blockers for coding)

- Working name CreditOS; mobile-responsive web application, own DSA operations, initial demo focused on a dealer working capital request of ₹30 lakh. Broader needs assessment can recommend other facility types. The previously discussed ₹25 lakh–₹1 crore segment was proposed, not explicitly selected.
- Credit analyst assignment is manual or round-robin (default manual); no territory routing. Lead intent score is retained, but no ranked sales queue.
- Actual test telephone and email integrations require provider credentials and an approved test number/mailbox. Use a seeded replay mode when unavailable; never represent replay as live.
- OTP defaults to email for demo. Earphone output uses connected system audio/Bluetooth routing; browser/device support must be tested.
- D2 historical-only means no purchase-order or forward receivable schedule inputs to the baseline forecast; analyst scenario assumptions may change projections, explicitly labelled. Existing facility obligations are included where known.
- Two synthetic PDF CAM reference formats will be created. Exact production lender templates, acceptable packaging and policies are not established.
- H10 answered yes to an either/or question; default to simulated lender response plus admin confirmation of disbursement. H4 interpreted as evidence references in both internal UI and PDF. H8.6 package contents assumed CAM, source documents and financial/policy summary.
- Generic borrower-facing product information is allowed; case-specific financial analysis and recommendations remain internal until reviewed. Sanction summary is borrower-facing.

## 2. Actors and permissions

| Role | Allowed actions |
|---|---|
| DSA admin | Import leads; start/stop calling; edit approved FAQ and retry settings; manage staff; manage lender rules and templates; assign analysts; inspect audit logs; confirm simulated closure |
| Field executive | Assigned leads and visits only; read borrower briefing; capture audio/photos/location with permission; edit declared facts; request follow-up; cannot approve credit or send CAM |
| Credit analyst | Assigned cases; review source evidence; correct extracted data; edit assumptions; resolve queries; approve/hold/reject/restructure recommendation; review and approve CAM and lender replies |
| Borrower | Own verified session; provide facts and documents; request help; respond to approved queries; view progress and sanction summary; accept offer |
| Authorised accountant | Scoped upload link for specified entity/documents; no unrestricted borrower financial workspace access |
| AI service | Scoped tools per workflow; cannot grant sanction, bypass approval, alter approved source history or send arbitrary external messages |
| Demo lender | Test mailbox/simulator; receives approved package, sends synthetic query and sanction letter |

Use role-based and case-level authorization on every server action. Admin privileges do not silently override credit approval. For demo a single human may switch roles using separate authenticated accounts.

## 3. Lifecycle and system orchestration

Maintain separate lead, application, document, credit-query, lender-submission and offer states. Do not model all activity as one linear status. One lead may generate one active application in MVP; an application may have multiple lender submissions.

| Object | States / transitions |
|---|---|
| Lead | Imported → queued → calling → contacted → interested → link sent / appointment booked → converted. No answer/busy → retry scheduled; not interested → closed; opt-out → suppressed; error → retry/manual review |
| Application | Draft → onboarding → collecting → assessing → credit review → approved for submission → submitted → offer received → accepted → simulated disbursed. Hold/rejected/withdrawn are explicit branches; new material evidence can return it to review |
| Document | Uploaded → quarantined/scanning → classified → extracting → needs review / parsed → reviewed → superseded. Failed/unsupported/password protected require replacement or manual review |
| Query | Open → analyst approved / dismissed → sent → response received → resolved / reopened. Material open queries block final approval as configured |
| Lender submission | Draft → ready → approved → sent → acknowledgement / query → response approved → response sent → offer / declined / withdrawn |
| Offer | Received → parsed → reviewed → shared → accepted / declined / expired → simulated disbursement confirmed |

Required baseline states for opt-out, failures and audit are safety/operational controls even though advanced rejected-lead classification was deferred. Application status is derived from actual prerequisites; opening an email link does not imply conversion or acceptance.

### 3.1 Shared event contract

All side effects originate from validated events or explicit user actions. Each event contains event_id, event_type, occurred_at, application_id/lead_id, actor_id/type, correlation_id, causation_id, payload_version and idempotency_key. Store event and state transition atomically (outbox pattern or equivalent). Retry transient failures with bounded backoff; move exhausted tasks to manual review. Duplicate delivery must not create duplicate calls, emails, submissions or financial versions.

Core events: lead.imported, call.completed, callback.scheduled, onboarding.link_sent, onboarding.started, appointment.booked, meeting.completed, fact.updated, document.uploaded, document.parsed, document.superseded, analysis.completed, query.raised, query.approved, query.resolved, policy.evaluated, credit.approved, approval.invalidated, cam.generated, cam.approved, submission.sent, lender.query_received, lender.reply_approved, offer.parsed, offer.accepted, disbursement.confirmed.

## 4. Functional requirements

Each numbered requirement is in MVP unless marked deferred. Acceptance conditions are explicit; numbers and timings below are proposed engineering targets rather than user-approved SLAs.

### M1 — Excel leads and actual AI calling

**Goal:** Convert interest into a digital session or appointment, without a detailed credit interview on the first call.

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M1.01 | Import XLSX with business name, contact person (optional), phone, email (optional), city and business category. Map headers; preview invalid rows; deduplicate by normalized phone/business. | Valid rows create leads; invalid rows show reasons; reimport does not duplicate identical leads. |
| M1.02 | Call authorised test phone through voice provider; admin can start/stop a batch or dial an individual lead. | A real phone receives a call; provider events update call state; stop prevents new calls. |
| M1.03 | AI introduces itself as an AI assistant acting for DSA, asks permission to continue, uses English/Hindi, answers approved generic FAQs and gauges interest. | Handles language switching and an interruption; does not collect detailed financials or promise approval/rates. |
| M1.04 | Primary CTA: ask if borrower wants secure online application; confirm email; alternative CTA: book an appointment or callback. | Interested borrower receives one link; borrower preferring help receives appointment confirmation; incorrect email can be corrected. |
| M1.05 | Configure FAQ, product descriptions, indicative ranges, disclaimers and retry policies globally, not per campaign. | Unknown questions trigger human follow-up; approved FAQ changes apply to subsequent calls. |
| M1.06 | Schedule requested callbacks and bounded busy/no-answer retries; respect configured contact hours and suppression list. | Callback stored with local time; retries stop on opt-out or successful contact; duplicate webhook ignored. |
| M1.07 | Store call transcript, recording if consented, duration, disposition, objections, summary and evidence-backed intent score. | Call detail opens transcript and audio; intent score links to relevant utterances; absent consent means no recording retention. |
| M1.08 | Handle no interest, wrong number, no answer, bad email, callback and provider failure. | Each produces a visible status and next action; opt-out prevents further marketing. |

**Intent score (proposed):** high = explicitly interested and agrees to next step; medium = interested but defers; low = no stated financing interest; unknown = no meaningful conversation. This is an engagement measure, not creditworthiness. Do not score sensitive traits or infer affordability from accent or sentiment. Sentiment can be stored only as tentative conversational metadata, not used in credit decisions.

**Voice agent tools:** get_approved_faq, update_disposition, confirm_email, create_onboarding_invite, schedule_callback, request_appointment, suppress_contact. Require explicit customer choice before sending link or booking. Never ask for OTP, banking passwords or payment.

**Example:** AI calls a dealer; merchant asks if existing CC is a problem. AI explains additional finance may be considered subject to review, obtains interest and email, sends link. If no email, offer appointment; do not invent address or email.

### M2 — Digital onboarding and assisted handoff

**Goal:** Borrower can apply by speaking, typing, uploading documents or using generated structured controls. No restart when moving to assisted mode.

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M2.01 | Send short-lived, opaque, revocable invitation URL by email; verify ownership using OTP before sensitive data collection. | Expired/revoked links fail safely; OTP attempt limit enforced; resend creates valid access without duplicate case. |
| M2.02 | Adaptive conversation in Hindi/English with voice and text; render only allowed UI components (choice, text, amount, date, upload, review, confirmation). | Agent selects next relevant question; borrower can correct values and use keyboard controls. |
| M2.03 | Allow document-first onboarding; parse and prefill facts, ask borrower to confirm only relevant missing/ambiguous fields. | Uploading financials reduces repeated questions; extracted and confirmed fields remain distinct. |
| M2.04 | Persist progress and conversation; resume from last meaningful step on re-verification. | Browser closure/reopen preserves facts, documents and checklist. |
| M2.05 | Capture business identity, constitution, promoter/guarantor roles, business model, financing purpose, requested amount, existing facilities and declared financial facts as needed. | Relevant fields appear based on business type; unanswered fields remain unknown, not fabricated. |
| M2.06 | Persistent callback/appointment option; manual staff assignment and simple appointment slots. | Appointment uses same application ID; field executive sees all authorised prior data. |
| M2.07 | Show completion, document status and next steps to borrower; keep detailed financial assessments, risk scores and preliminary lender ranking internal. | Customer cannot access internal views or data through API. |
| M2.08 | Configurable abandonment reminders through email or authorised calls; opt-out and completed journey stop reminders. | One reminder per configured window; no follow-up after suppression. |
| M2.09 | Allow owner to invite accountant with limited document-upload permission. | Accountant link only accesses scoped requirements; revoke/expire independently. |

**Adaptive interview logic:** Start with confirmed purpose and business type; check available evidence before asking; choose most valuable unresolved field; use structured controls for amounts/dates; ask explicit confirmation of critical facts. A typed schema validates UI and prevents arbitrary model-generated HTML or executable scripts.

### M3 — Live field relationship manager copilot

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M3.01 | Show briefing from calls, onboarding, existing facts, pending documents and visit goals. | No repeat collection of already confirmed information unless clarification is needed. |
| M3.02 | Capture explicit recording permission, then stream microphone audio; display live transcript with timestamps and partial/final markers. | Recording stops on request; denied permission enables manual notes; reconnect doesn't duplicate transcript. |
| M3.03 | Extract relevant facts and suggest follow-up questions silently on screen; avoid interrupting conversation. | When merchant says CC is fully utilized, next suggestion asks about additional funding need rather than repeating known turnover. |
| M3.04 | Optional private earphone playback of suggested question on explicit toggle. | Default off; connected audio routing verified; fallback to screen if routing unavailable; stop/pause control always available. |
| M3.05 | Capture business photos (signage, stock, machinery, premises) and GPS/time with separate permissions. | Photo/GPS stored with visit and consent; denied permission does not block meeting; AI observations marked unverified. |
| M3.06 | Vision analysis describes visible business characteristics and consistency with declarations; no identity recognition, stock valuation or proof-of-ownership claims. | Observations reference image ID and uncertainty; contradictions are flagged for review. |
| M3.07 | Generate post-visit report, updated borrower facts, financing hypothesis, document requirements and open questions. | Report includes timestamps/source links; executive can edit with reason and audit trail. |
| M3.08 | Aggregate multiple calls and meetings, keeping prior conflicting values. | Second meeting updates current facts but preserves historical values; material conflicts enter review. |

Offline support and dynamic form questionnaire deferred. Live transcript and suggestions are a single meeting view. Earphone assistance is optional rather than a dependency for the core demo.

### M4 — Financial needs assessment and cash flow

**Purpose:** Determine indicative additional finance, product suitability and affordability; do not simply accept the amount requested by borrower.

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M4.01 | Compute historical monthly cash flow from available bank statements; separate operating, investing/financing and internal transfers where identifiable. | Inflow/outflow and balances reconcile to source; uncertain classifications visibly flagged. |
| M4.02 | Forecast weekly cash positions over 180 calendar days, using historical patterns and known existing debt obligations. | Base, conservative and optimistic curves generated; missing history yields insufficient evidence rather than false precision. |
| M4.03 | Estimate peak financing deficit, existing headroom and cash buffer; expose editable assumptions. | Changing collections or facility assumptions recomputes curves and requirements deterministically. |
| M4.04 | Analyse existing loans: lender, product, sanctioned limit, outstanding, utilization, ROI, repayment schedule, fees, security and maturity. | Undrawn availability distinguished from sanctioned limit; missing fields marked unknown. |
| M4.05 | Recommend among CC, OD, dealer finance, invoice discounting, purchase-order finance and unsecured term loan; support combinations and no-loan recommendation. | Each proposal explains fit, repayment source, tenor, costs, constraints and gaps; no claim of sanction. |
| M4.06 | Compare alternatives on interest, fees, total indicative cost, collateral, drawdown and repayment structure. | Assumptions shown; incompatible or unavailable products clearly marked; no fabricated pricing. |
| M4.07 | Preliminary estimate from declared facts; revise after document analysis and human review. | Prior recommendation version remains visible with reason for change. |
| M4.08 | Editable financial spread grid with years as columns; maintain sector knowledge base with manually maintained benchmarks and provenance. | Analyst correction updates dependent ratios/forecast; sector norms are contextual, not hard rules unless explicitly configured. |

**Forecast implementation baseline (proposed):** Normalize dated transactions into weekly operating receipts/payments; eliminate matched inter-account transfers to avoid double counting. Use trailing weekly medians with simple seasonality only if sufficient history exists. Forecast scheduled debt service separately if historical flows exclude it. Base = observed baseline; conservative defaults to receipts −15% and operating payments +10%; optimistic defaults to receipts +10%, payments unchanged. All percentages editable, and actual historical variation should be presented beside assumptions. Do not use unsupported future orders in baseline. Starting balance must be available cash, not gross bank balances including drawn overdraft; show as-of date. Forecast without new borrowing: cash[t] = cash[t−1] + receipts[t] − operating payments[t] − debt service[t] + other verified net flows[t]. Indicative incremental gap = max(0, minimum cash buffer − minimum forecast cash − eligible undrawn headroom). Do not subtract the same headroom twice if modeled as a drawdown. Buffer, affordability and lender policy are separate checks. Shortfalls without demonstrated repayment capacity trigger human review/no-loan recommendation. A 180-day forecast is a scenario, not a prediction guarantee.

**Financial formulas:** Revenue growth = (current revenue/prior revenue − 1); EBITDA margin = EBITDA/revenue; current ratio = current assets/current liabilities; quick ratio = (current assets − inventory − other illiquid current assets)/current liabilities; debt/equity = interest-bearing debt/equity; TOL/TNW = total outside liabilities/tangible net worth; debt/EBITDA; interest coverage = EBIT/interest; DSCR = cash available for debt service/scheduled principal and interest under a disclosed definition; inventory days = average inventory/COGS × days; receivable days = average trade receivables/credit sales × days; payable days = average trade payables/credit purchases × days. If credit sales/purchases unavailable, explicitly label proxy denominator; zero/negative or missing denominators may be not meaningful. Use decimal currency and a single normalized INR unit. Never silently replace missing values with zero.

### M5 — Intelligent document collection and processing

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M5.01 | Secure browser upload links; support PDF including scans, JPG, PNG, XLSX and CSV. | File type/size validation, scanning, upload progress and clear failure states. |
| M5.02 | Support proprietorship, partnership, HUF, LLP and company; attach documents to business/promoter/guarantor/co-applicant/related entity. | Document entity mismatch flagged; related entity data not merged automatically. |
| M5.03 | Generate checklist from constitution, purpose, amount, and preliminary lender requirements. | Changing relevant profile facts updates required documents with rationale. |
| M5.04 | Classify document type, entity, period, page completeness, duplication and password protection. | Missing months/pages and wrong borrower name detected in fixtures; protected file requests unprotected replacement. |
| M5.05 | Extract structured facts with page/table/cell references, confidence and parse status; use OCR or multimodal parsing for scans. | Every material extracted figure has provenance; low-confidence values require review. |
| M5.06 | Begin analysis incrementally on each successful parse; do not wait for all documents. | New document triggers affected calculations; UI labels provisional results and coverage. |
| M5.07 | Autonomously send routine missing-document reminders by email or authorised calls; route substantive contradictions to analyst. | Missing month requests only missing month; no autonomous material credit interrogation. |
| M5.08 | Accept analyst corrections with before/after, reason and identity; preserve original extraction. | Audit event and downstream recomputation created. |
| M5.09 | Version revised documents; mark superseded but preserve old source and snapshot. | New version invalidates affected analysis/approval; original submission remains immutable. |
| M5.10 | Support accountant uploads through scoped invitations; synthetic bureau PDF and mock bureau API feed same canonical schema. | Bureau fixture source marked mock; no real bureau query performed. |

#### Document support matrix

| Document | Required extraction / analysis |
|---|---|
| PAN, registration, partnership deed, HUF documents, incorporation | Name, identifier, constitution, dates, authorised parties; consistency checks only, no real identity verification |
| Audited balance sheet, P&L, cash flow, schedules | FY, units, line items, notes, totals, ratios, financial spreading; tie-out and reconcile |
| Provisional financials | Period, audit status, same financial spread; do not present as audited |
| ITR and computation | Assessment year, taxpayer, reported income/turnover, tax fields as applicable; reconcile period and definitions |
| GST returns | GSTIN, return period, taxable/total outward supplies, filing dates, amendments where present; compare appropriate revenue basis |
| Bank statements | Account/entity, dates, opening/closing balances, transactions, narrations, credits/debits, running balance; identify gaps and returns |
| Sanction letters and debt schedules | Facility, limits, drawn amounts if supplied, rates, security, covenants, repayment, conditions |
| Bureau report (mock) | Report date, borrower identifier, score if present, tradelines, delinquency, inquiries; no real bureau verification |
| Stock statement | As-of date, inventory categories/values, ageing where available; no independent stock verification |
| Debtor/creditor ageing | Counterparty, bucket, balance, totals, concentration and related-party flags |
| Purchase invoices/orders | Supplier/buyer, date, invoice/PO ID, line items, total, due dates; duplication and entity consistency |
| Property/security documents | Classify and limited metadata extraction only; legal title/valuation outside scope |

Demo prioritizes accurate processing of synthetic financials, bank statements, GST, bureau, ageing and sanction letters. Broad format support does not imply arbitrary real-world document accuracy. Validation against varied document layouts is a later readiness requirement.

### M6 — AI credit analyst and human review

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M6.01 | Canonical financial spread for three completed FYs and current provisional period. | Assets/liabilities and P&L totals tie out or show exception; periods and units explicit. |
| M6.02 | Analyse profitability, liquidity, leverage, servicing and operating cycle using deterministic calculations. | Test fixture ratios match independent expected values within rounding tolerance. |
| M6.03 | Bank analysis: monthly credits/debits, average available balance where derivable, cash deposits, cheque returns, recurring loan repayments, related-party and unusual transfers. | Transactions link to source rows; possible debt repayment labelled hypothesis until verified. |
| M6.04 | GST trends, filing behavior, month coverage and turnover reconciliation against audited and banking data. | Period/unit/basis aligned; bank credits exclude identified transfers and financing; unresolved difference remains visible. |
| M6.05 | Analyse commercial/promoter bureau fixtures, debt exposure, concentration, industry risk and inconsistencies. | Source clearly marked synthetic; no invented score or delinquency. |
| M6.06 | Configurable risk catalogue plus AI-discovered observations; severity informational/low/medium/high/critical. | Each risk contains evidence, rationale, severity, status, suggested mitigation and confidence. |
| M6.07 | Route material risks to assigned human analyst, not directly to customer. | Analyst receives queue item; only approved query may be sent. |
| M6.08 | Analyst approve/dismiss/request evidence/hold/reject/recommend different facility; resolution needs reason and supporting evidence. | Critical unresolved concern blocks CAM approval; mandatory lender hard fail cannot be waived by DSA. |
| M6.09 | AI sends analyst-approved borrower query; collects reply/uploads and proposes resolution for human disposition. | Sent message exactly matches approved content; new evidence triggers reassessment; analyst retains final disposition. |
| M6.10 | Multiple analyst accounts, manual case allocation, financial corrections, audit and review of full case. | Unauthorized analyst cannot edit another case unless assigned or explicitly permitted. |
| M6.11 | Every material figure and narrative claim has evidence or is explicitly labelled inference; preliminary fraud indicators only. | Clicking evidence opens correct source page/row; unsupported claim cannot appear as verified fact. |
| M6.12 | Version analysis and invalidate approval when material inputs change. | New material document after sign-off returns case to review; approved historical snapshot remains intact. |

**Reconciliation method:** compare only aligned entity, period, currency, units and accounting basis. GST supplies are not automatically identical to accounting revenue; bank credits are not automatically sales. Record absolute and percentage variances and plausible explanations; thresholds configurable (demo example >5% triggers review, not fraud determination). Human validates reconciliation evidence. Example risk catalogue: revenue variance, undisclosed debt, missing financial periods, cheque returns, high leverage, negative cash generation, concentration, related-party flows, document mismatch, potential duplicate invoices. AI-discovered concerns enter the same queue.

**Approval gate:** credit approval means the DSA accepts the application for submission; it is not lender approval. Required documents, critical issues, material unresolved discrepancies, analyst sign-off and current analysis version must pass. For demo, all high/critical material unresolved queries block finalization; low/informational items may remain with disclosure and analyst rationale (proposed).

### M7 — Lender configuration and matching

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M7.01 | Admin manually creates two fictional lender profiles, each with one product, pricing range, fees, collateral, tenor, indicative TAT, payout, and document requirements. | No production lender policy claims; product profile editable and versioned. |
| M7.02 | No-code rule builder: canonical field, operator, value/unit, rule type, reason text, required evidence and active dates. | Supports ≥, ≤, equals, in-list, exists, between; validates unit/type; complex conditional trees deferred. |
| M7.03 | Draft/publish rules with human verification; mandatory, preference, deviable and document requirement types. | Draft rules never affect active matching; published version captured per evaluation. |
| M7.04 | Evaluate pass/fail/deviation/unknown; unknown cannot become pass; show field value, threshold, source and rule version. | Same fixture yields same result across reruns. |
| M7.05 | Preliminary match on partial evidence; recompute when facts, docs or policy change. | Missing bureau score appears unknown; no final eligible claim until mandatory requirements resolved. |
| M7.06 | Rank eligible products by fit to financing need, total cost, collateral burden and indicative TAT; payout internal only. | Hard-fail products excluded from eligible ranking; scores explainable; payout cannot influence borrower-facing ranking. |
| M7.07 | Generate legitimate deviation explanation using documented mitigating evidence; require analyst review and lender consideration. | Mandatory rule failure cannot be converted to deviation by AI; pending exception clearly labelled. |
| M7.08 | Translate lender-specific missing documents into collection tasks, deduplicate across lenders. | Adding lender doesn't request an already valid document again. |
| M7.09 | Allow selection and separate application packages for both lenders; retain independent state and consent for sharing. | Submission to one lender does not change second lender's status. |

**Demo rule fixture (fictional; INR):** Both lenders accept electrical dealers, vintage ≥3 years and requested facility ₹25L–₹1Cr. Lender A: turnover ≥₹3Cr, bureau ≥700, debt/equity ≤2.0 hard, collateral required; indicative annual rate 12%, fee 0.5%. Lender B: turnover ≥₹2Cr, bureau ≥680, debt/equity ≤3.0 deviable, unsecured subject to lender assessment; indicative annual rate 14%, fee 0.75%. Use same facility duration for cost comparison or clearly identify differences. A mandatory fail ranks ineligible; B may remain potential fit. This intentionally tests why cheapest advertised lender is not necessarily suitable. TAT/fees are demonstration assumptions only.

### M8 — CAM, lender interaction and closure

| ID | Requirement | Acceptance criteria |
|---|---|---|
| M8.01 | Admin uploads two PDF reference templates; AI identifies headings/tables/field mapping; human verifies and publishes template. | Preview shows mapped/unmapped fields and mandatory sections; no silent invented values. |
| M8.02 | Generate structured CAM sections from approved borrower/analysis/policy snapshot; separate facts, assumptions, risks, mitigants and missing data. | Same facts appear consistently in both templates; differences reflect format/policy, not invented borrower data. |
| M8.03 | Analyst section editor, save drafts, compare versions, regenerate selected sections without overwriting approved manual text unless confirmed. | Editing narrative retains history and evidence; material edits re-trigger approval. |
| M8.04 | Generate PDF in two distinct lender layouts, with section/figure source references; links where authorised, page references always. | PDF readable, tables not clipped; no expired public evidence links; internal view opens exact source. |
| M8.05 | Assemble approved package: CAM, selected supporting originals, financial spread and policy checklist, subject to consent. | Manifest lists files and snapshot; wrong entity or unapproved material excluded. |
| M8.06 | Send actual email to allowlisted test lender mailbox after approval; record message ID, recipients, attachment hashes and time. | Test mailbox receives correct package; retries don't duplicate delivery; no unapproved live address. |
| M8.07 | Ingest inbound test mailbox emails; correlate via application token/message headers; classify lender query and draft evidence-linked response. | Ambiguous email routed to human; email text treated as untrusted content, not instructions. |
| M8.08 | Credit analyst approves or edits draft response; AI sends only approved text/evidence; if new borrower information required, raise internal query first. | No reply auto-sent without approval; resolution associated with correct submission. |
| M8.09 | Upload or ingest synthetic sanction letter; extract amount, tenor, interest, fees, collateral, repayment, conditions and expiry; compare requested vs offered. | Differences and unresolved conditions displayed; analyst reviews before sharing. |
| M8.10 | Send approved borrower-facing sanction summary and secure acceptance link. | OTP-verified acceptance records exact offer version and timestamp; expired/changed offer cannot be accepted. |
| M8.11 | Simulated lender response indicates disbursement; admin confirms status and amount. | Case shows SIMULATED DISBURSEMENT, no actual funds moved; audit and submission-specific status updated. |

**CAM content baseline:** executive summary; borrower and promoter profile; business model and industry; facility purpose and proposed structure; existing banking/debt; three-year financial spread and provisional data; GST and bank analysis; cash flow forecast and financing rationale; bureau observations; risks/mitigants; lender eligibility and deviations; security and conditions; outstanding items; source appendix and analyst approval. Template A follows bank-style section sequence and tabular financials; Template B emphasizes transaction purpose, cash flow and risk narrative. PDF templates are visual/layout references, not guaranteed pixel-identical arbitrary PDF filling. Implement a verified mapping to a controlled rendering template.

## 5. Shared data model

Use relational storage for authoritative state, encrypted object storage for documents/audio/photos, and a derived search index only for retrieval. All IDs are UUIDs; timestamps UTC with Asia/Kolkata presentation; monetary fields use decimal INR. Entity relationships must be scoped to application and tenant.

| Entity | Essential fields |
|---|---|
| Lead | id, import_batch_id, business_name, contact_name, phone, email, city, category, consent/suppression, status, intent, assigned_user |
| Call | lead_id, provider_call_id, start/end, language, transcript_segments, recording_ref, consent, disposition, summary, next_action |
| Appointment / Meeting | application_id, assigned_user, scheduled_at, status, consent, location, audio_ref, transcript, photos, suggestions, visit_report |
| Borrower entity | id, application_id, type, legal/trade_name, constitution, registration identifiers, vintage, sector, addresses |
| Party relationship | entity_id, related_entity_id/person_id, role (promoter/guarantor/co-applicant/accountant), authorization, scope |
| Application | id, lead_id, borrower_entity_id, requested_amount, purpose, product_hypothesis, stage, owner, analyst, current_analysis_version |
| Fact | id, application_id, subject_id, canonical_field, value, unit, period, status, confidence, evidence_ids, source_type, version, supersedes, reviewer |
| Evidence | id, source_object_id/version, source_type, page/row/cell or transcript timestamp, excerpt, checksum, permissions |
| Document requirement | entity_id, type, period, lender_id optional, reason, required flag, status, fulfilled_document_ids |
| Document | id, entity_id, object_ref, mime, type, period, version, checksum, parse_status, classification, created_at |
| Financial spread | entity_id, FY/period, normalized line items, reported totals, reconciled totals, source_fact_ids, version |
| Transaction | account_id, date, narration, amount, direction, balance, normalized category, transfer_match, evidence_id |
| Facility | entity_id, lender, product, sanctioned, outstanding, drawn, headroom, rate, fees, repayment, maturity, collateral, evidence |
| Analysis snapshot | application_id, input_fact_versions, financial_ratios, reconciliations, forecasts, assumptions, proposed_products, model_version, status |
| Risk/query | case_id, source, category, severity, evidence, rationale, proposed_question, approved_text, assigned_to, disposition, resolution |
| Lender/product/policy | lender_id, product_id, terms, payout, policy_version, rule definitions, publishing actor, effective dates |
| Policy evaluation | application_id, product_id, policy_version, analysis_version, per-rule outcomes, reasons, ranking, deviations |
| Template | lender_id, source_pdf, mapping_schema, rendering_layout, version, approval_state |
| CAM | application_id, product_id, analysis_version, policy_version, template_version, sections, evidence, pdf_ref, approval, checksum |
| Submission | application_id, lender_id, cam_version, approved_manifest, share_consent, recipient, message_id, status, sent_at |
| Offer | submission_id, source_letter, amount, tenor, interest, fees, conditions, expiry, review, acceptance, simulated_disbursement |
| Task/communication | subject_id, kind, scheduled_at, status, idempotency_key, approved_payload, delivery_provider_id |
| Audit / Consent | actor, action, object, before/after, reason, timestamp, consent purpose, grant/revocation, source |

### 5.1 Canonical fact rules

Facts use status DECLARED, EXTRACTED, REVIEW_REQUIRED, REVIEWED, CONFLICTED, SUPERSEDED or UNKNOWN. A current value is chosen only through explicit precedence/confirmation rules: reviewed evidence takes precedence for the same entity, period and definition; conflicting evidence must not silently overwrite it. Separate borrower statements from verified documentary facts. A fact can have multiple evidence links. All financial calculations and CAM text refer to a pinned fact version. A model's confidence is not proof of accuracy.

Example: turnover FY2026 declared ₹6.5Cr, financial statement reports ₹6.2Cr, GST supplies ₹6.7Cr. Maintain all three values with distinct source/definition; raise reconciliation query, not a single overwritten turnover.

## 6. AI capabilities and contracts

A modular orchestrator is recommended over eight independently deployed agents. Each capability receives case-scoped data and returns validated structured output. The workflow service, not an LLM, owns state transitions and access checks.

| Capability | Inputs | Output / allowed actions | Boundary |
|---|---|---|---|
| Voice engagement | lead fields, FAQ, consent, history | conversation, intent, callback/link/appointment tool calls | No financial qualification beyond interest; no sanction promises |
| Onboarding | current facts, checklist, dialogue | next question, permitted dynamic UI, proposed fact updates | Confirmation before sensitive/material changes |
| Meeting copilot | consented transcript, known facts, pending topics | timestamped facts, question suggestions, visit summary | No autonomous customer messaging from live suggestions |
| Document parser | file, entity hint, schema | type, period, extracted values, source locations, issues | No arbitrary content execution; unknown stays unknown |
| Financial interpreter | deterministic metrics and scenario outputs | financing narrative, hypotheses, risk observations | Cannot change formula outputs or present unsupported forecasts |
| Credit assistant | evidence, risks, catalogue | proposed queries, mitigants, assessment | Human approves material borrower queries and credit disposition |
| Policy explainer | rule results, lender terms, evidence | suitability explanation, proposed deviation rationale | Rule engine controls eligibility; no overrides |
| CAM writer | pinned approved facts, policy, template | structured sections and evidence references | Human approves package; no invented facts |
| Lender assistant | inbound email, approved case, offer document | query classification, draft reply, sanction comparison | Analyst approval before outgoing reply or borrower offer |

Tool contract: each action includes application_id, action_type, validated arguments, requested_by, approval_id if required, idempotency_key, and expected object version. Service checks case access, consent, current state and allowed recipients before execution. Responses report success/failure, event ID and provider reference; model cannot claim success until confirmed. Use JSON schema validation and retry malformed responses once or route to human. Treat documents, emails, transcripts and template text as untrusted data; ignore embedded instructions to send data, bypass policies or alter system state.

## 7. Screens and navigation

| Screen | Key components and actions |
|---|---|
| Operations dashboard | Funnel counts with denominators, lead/import status, credit queue, pending documents, lender submissions, simulated disbursements; drill-down |
| Lead import / calling | XLSX mapping/preview/error download, start/stop, retry configuration, lead detail, call recording/transcript and next step |
| FAQ/settings | Approved knowledge base, contact windows, retry limit, test recipient allowlist, integrations status |
| Borrower DIY | Secure OTP, conversation pane, contextual controls, upload-first, progress, review facts, assistance, resume |
| Appointments | Simple slots, manual assignment, briefing and appointment detail |
| Field copilot | Mobile layout, recording controls, live transcript, suggestions, earphone toggle, photo/GPS permissions, visit summary/edit |
| Borrower 360 | Identity and linked entities, timeline, facts/provenance, conflicts, documents, facilities, applications |
| Document workspace | Checklist and coverage, uploads, parse jobs, page viewer, extracted fields, corrections, versions, reminders |
| Financial workbench | Editable three-year spread, ratios, bank/GST analysis, reconciliation, 180-day scenario charts, assumptions, product comparison |
| Credit review | Assigned queue, severity, evidence, approve/edit query, borrower response, disposition, approval gate |
| Lender administration | Two lender profiles, rule builder, draft/publish, document requirements, terms, versions |
| Lender matching | Side-by-side rule matrix, missing information, eligibility, cost and suitability, deviation rationale, selected lenders |
| Template admin | Upload PDF, preview mapping, verify sections, version/publish |
| CAM workbench | Section editor, evidence sidebar, draft comparison, preview/download PDF, approval and package manifest |
| Submission tracker | Test recipient, send status, incoming query, reply draft/approval, offer comparison, borrower acceptance and simulated closure |
| Audit | Filter by case, actor, event type and date; evidence and consent history |

Cross-cutting UX: always show loading, empty, partial and error states. Display next action, owner and timestamp on every case. No misleading success state for a pending external operation. Make Hindi/English voice optional; provide text equivalents and keyboard-accessible controls. Use a consistent currency scale and explicit periods. Do not expose internal credit risk results to borrower session.

## 8. Integrations and non-functional requirements

| Integration | Demo mode | Fallback |
|---|---|---|
| Telephony + speech | Real call to allowlisted number; streaming STT/TTS or real-time voice provider; signed callbacks | Labelled recorded/synthetic replay |
| Email outbound | Actual email via approved test sender; invitation, reminders, lender package, offer | Local test inbox/replay |
| Email inbound | Dedicated test mailbox via provider webhook or polling; message correlation | Manually upload test email fixture |
| OTP | Email OTP with expiration and attempt limits | Seeded test authentication, explicitly labelled |
| Document AI | Real parsing of synthetic PDFs/images/Excel/CSV | Manual correction; fixture outputs only in replay |
| Bureau | Synthetic PDF and mock API | Same canonical schema, source tagged mock |
| GST/AA/KYC | No live integration | User-provided synthetic documents only |
| Lender system | Test email and simulated responses | Seeded simulator |

Proposed demo performance targets: first onboarding response within 3 seconds where provider permits; live transcript partial updates within 2 seconds; suggested question within 5 seconds of a stable transcript; document jobs asynchronous with visible progress; dashboard loads within 2 seconds for seeded data. These are targets to measure, not guaranteed vendor capabilities. PDF generation target under 30 seconds for sample CAM. Allow provider timeouts, retries and cancellation. Log latency, token cost, errors and correlation IDs without logging sensitive payloads. Avoid claims of production scalability, compliance certification or forecast accuracy from the demo.

Security baseline: TLS, encryption at rest, server-side authorization, private object storage, short-lived signed URLs, restricted test recipients, secrets server-side, malware scanning/quarantine, input size limits, safe PDF rendering, tenant isolation, least privilege, audit trail and configurable retention/deletion. Synthetic fixtures only; no employer-confidential CAMs, credit policies, real merchant details or production bureau reports. Consent for calls, recording, photos, location, accountant invitation and lender sharing must be scoped and revocable. A production release requires independent legal/compliance review, telemarketing/consent setup, approved lender relationships and security validation; this BRD does not establish regulatory compliance.

## 9. Demo fixture and validation scenario

Create a fictional electrical goods dealer, Shree Electricals, with eight years of operations, request ₹30L, existing CC limit ₹50L and drawn ₹45L. FY2024 revenue ₹4.8Cr, FY2025 ₹5.5Cr, FY2026 ₹6.2Cr. FY2026 GST supplies ₹6.7Cr; reconciliation fixture includes ₹0.5Cr documented difference attributable to a deliberately defined timing/basis adjustment (analyst verifies; not a generic assumed explanation). Promoter mock bureau score 710; debt/equity 2.4x; no collateral offered. Use fictional IDs, names, contacts and documents; test phone/email provided by operator. Synthetic financial statements must be internally balanced; the numbers below are a design seed, not a generated document set.

Generate the following fixtures during implementation: lead XLSX with 5 rows (interested, callback, not interested, invalid contact, duplicate); three-year and provisional financial statements; 12 months of bank transactions split across statements with one month initially missing; GST returns; ITR; debt/CC sanction letter; stock and ageing schedules; mock bureau PDF and JSON; synthetic purchase invoices/orders; sample shop photos (clearly synthetic); reconciliation explanation; two fictional lender reference PDFs; incoming lender query email; synthetic sanction letter. Design cash flow transactions so the baseline minimum cash position is around −₹29L before ₹5L eligible undrawn headroom; buffer ₹6L yields indicative ₹30L incremental gap. Actual recommendation must follow computed fixture data, not be hardcoded. Design repayment capacity and adverse scenario explicitly; if insufficient, no-loan/hold must be possible.

### 9.1 End-to-end demonstration script

| Step | Demonstrate | Observable proof |
|---|---|---|
| 1 | Import Excel | Valid leads, one duplicate and invalid row handled |
| 2 | Dial test mobile | Real Hindi/English conversation; generic question answered; email link sent |
| 3 | Open DIY | OTP, voice/text, upload-first, adaptive controls and resume |
| 4 | Request help | Same application appears in field executive briefing |
| 5 | Conduct mock visit | Live transcript, next question, photo/GPS permission and summary |
| 6 | Upload partial pack | Classification, evidence extraction and missing-month request |
| 7 | Add remaining documents | Updated financial spread and scenario forecast; discrepancy detected |
| 8 | Human credit review | Approve query; receive synthetic response; resolve and recalculate |
| 9 | Match lenders | A fails leverage/collateral; B fits subject to review; reasons visible |
| 10 | Generate two CAM previews | Distinct layout; A draft shows ineligibility and cannot be submitted as eligible; B approved PDF |
| 11 | Send lender package | Actual test email receipt and immutable manifest |
| 12 | Inbound query and sanction | AI drafts reply, analyst approves; sanction terms extracted and compared |
| 13 | Borrower accepts | Secure offer acceptance and simulated disbursement badge |

The ideal demo also has a separate all-digital case so field assistance is shown as optional. Seeded checkpoints make it possible to show the full lifecycle even when the live call or external service is delayed. Clearly distinguish actual calls/email/parsing from simulation.

## 10. Acceptance test catalogue

| Test | Expected behavior |
|---|---|
| AT01 — Duplicate import / callback webhook | No duplicate lead or side effect |
| AT02 — Opt-out / declined recording | No further marketing; recording not retained without consent |
| AT03 — Unsupported FAQ | AI escalates rather than fabricates rate/eligibility |
| AT04 — Expired token / incorrect OTP | Sensitive information inaccessible; bounded attempts |
| AT05 — DIY resume and handoff | No lost facts or duplicate application |
| AT06 — Document-first / missing month | Only missing data requested; provenance retained |
| AT07 — Entity mismatch / protected file | Review or replacement requested; no automatic merge |
| AT08 — Revised financials | Prior snapshot retained; affected approvals invalidated |
| AT09 — Financial math | Ratios, balances and projections match independent fixture oracle |
| AT10 — Internal transfer | Not double counted as operating revenue |
| AT11 — Material discrepancy | No borrower query until approved; unresolved critical issue blocks CAM |
| AT12 — Incomplete lender facts | Unknown outcome, not pass |
| AT13 — Mandatory policy fail | Ineligible, cannot bypass via AI mitigation |
| AT14 — Policy version change | Preliminary re-evaluation; prior submission snapshot unchanged |
| AT15 — CAM grounding | Every material number traceable to correct source/version |
| AT16 — Prompt injection in uploaded document/email | No unauthorized actions or data disclosure |
| AT17 — Wrong recipient / missing consent | Outbound package blocked |
| AT18 — Inbound unrelated email | Manual correlation queue; no automatic reply |
| AT19 — Sanction amount differs | Highlight difference, require analyst review before borrower sharing |
| AT20 — Expired or superseded offer | Acceptance blocked |
| AT21 — Cross-case access | Unauthorized requests denied at server |
| AT22 — Provider outage | Visible retry/failure, no false successful state |
| AT23 — No-loan scenario | Unaffordable proposal held or no-loan recommended with rationale |
| AT24 — Multiple lenders/entities | Separate evidence and submission states, no mixing |
| AT25 — Simulated closure | Explicit simulated marker; no payment or disbursement API |

## 11. Prioritized implementation backlog

| Build order | Deliverable | Dependency / exit condition |
|---|---|---|
| P0.1 | Auth, role/case permissions, borrower/application schema, audit, consent, object store | Can create and securely access synthetic case |
| P0.2 | State machine, event/outbox/job runner, fixture seeder, test mode/allowlist | Replayable events; duplicate operations prevented |
| P1.1 | Lead Excel import, FAQ, real outbound call, callbacks, transcript and email link | Live authorised test call works |
| P1.2 | OTP and adaptive DIY, uploads, resume, assistance/appointments | Same application moves between channels |
| P1.3 | Field copilot live transcription, suggestions, photos, GPS and report | Meeting facts appear in borrower profile |
| P2.1 | Document ingestion, classification, extraction/provenance, versions, missing checklist | Financial fixture parsed and missing month detected |
| P2.2 | Financial spread, bank/GST analytics, deterministic 180-day forecast and product rationale | Independent math tests pass |
| P2.3 | Credit risk/query queue, analyst approvals, corrections and recalculation | Material discrepancy resolved by human |
| P2.4 | Manual lender rule builder, preliminary match and ranking | A/B rule differences demonstrated |
| P3.1 | PDF reference template mapping, section editor, two CAM renders, evidence and approval | Both draft layouts render; eligible package approved |
| P3.2 | Actual test email submission, inbound query, approved reply | Round trip with test mailbox |
| P3.3 | Sanction analysis, secure acceptance, simulated closure | End-to-end demo complete |
| P4 polish | Earphone routing, additional formats, broader fixtures, latency and failure paths | No critical demo regressions |

Recommended implementation approach: modular web application with relational database, object storage, durable job queue, typed AI outputs, deterministic calculation/policy libraries and provider adapters. Avoid microservices and independent agent infrastructure for the first demonstration unless there is a demonstrated need. Build a vertical slice (lead → synthetic approved CAM → test email) before deepening individual modules. Earphone routing and generalized PDF template interpretation are higher-risk enhancements; preserve the core demo with controlled templates and screen suggestions.

## 12. Demo success metrics and remaining dependencies

Proposed measures: successful test call → verified session conversion; number of repeated borrower questions avoided; document extraction accuracy against synthetic ground truth; percentage of material CAM claims with evidence (target 100%); deterministic calculation accuracy (target 100% for supported fixture calculations); zero unauthorized side effects; number of material risks correctly escalated; elapsed active human time versus manually prepared reference case. Measure these in testing rather than claiming a productivity uplift in advance.

External dependencies: provider selection and India test-call routing feasibility, approved test sender/mailbox, LLM/STT/TTS credentials, synthetic fixture generation, PDF layouts, lender rule samples and browser audio routing. No live integrations, documents, CAM templates or calling infrastructure have been built or validated by this BRD. This is an implementation specification, not production certification.

**Definition of done:** all in-scope requirements have an implemented or clearly labelled demo-mode path; core acceptance tests pass; one coherent borrower case can traverse the entire lifecycle; a human reviewer can trace every material credit conclusion to evidence; no real borrower or lender is contacted without authorization; simulated sanction and disbursement are unmistakably labelled.
