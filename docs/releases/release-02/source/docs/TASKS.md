# Dependency-ordered development backlog
One branch/release, incremental merge gates. Do not implement all tasks in a single coding-agent turn. Each task includes migration/rollback where applicable, UI states, tests and documentation.

| Task | Depends | Deliverable / exit |
|---|---|---|
| R02-T00 | none | Inventory repo, map BRD and VS-01 implementation, run original acceptance/regression, identify real providers/credentials and UX baseline; verify fixture oracle; spike real mic Hindi/English and output route on target device. Report blockers and migration plan. |
| R02-T01 | T00 | Additive schema, role FIELD_EXECUTIVE, consent types and evidence source mapping, flags, backup/backfill; legacy suite passes. |
| R02-T02 | T01 | Reuse application shell; create shared voice controls, status, evidence drawer, lender matrix and mobile layout primitives; screenshot/keyboard tests. |
| R02-T03 | T01–02 | Persist DIY checkpoint, typed UI actions and fact confirmation; document-first, review and resume; D-A01/05–07/09. |
| R02-T04 | T03 | Actual STT/TTS integration, transcript review, bilingual text fallback and media consent; D-A02–04. |
| R02-T05 | T03 | Assistance request, staff appointment assignment, borrower-safe status, reminder job; D-A08/10. |
| R02-T06 | T05 | Field briefing, visit lifecycle, manual notes, permissions; F-A01/02. |
| R02-T07 | T04/06 | Live stream, ordered final transcripts, reconnect and pause/stop; F-A03–05 transcript portion. |
| R02-T08 | T07 | Context-aware suggestions, fact proposals, conflict routing, private audio option; F-A03/06/08. |
| R02-T09 | T06–08 | Photo/GPS capture and vision, report generation/edit/publish, multi-visit timeline; F-A07/09–11. |
| R02-T10 | T01 | Lender/product version schema and legacy backfill, rule registry/validation/administration UI; L-A01/14. Can parallel T03–09 after T01. |
| R02-T11 | T10 | Deterministic preliminary evaluation, event-driven recompute, document requirement dedupe; L-A02/03/08/09. |
| R02-T12 | T11 | Cost and ranking, terms and evidence display, deviation review; L-A04–07. |
| R02-T13 | T09/11/12 | Per-lender selection, approval gates, existing CAM adaptation, independent send/manifest/consent; L-A10–13. |
| R02-T14 | all | Live integrated demo, UI polish, security and legacy regression, migrations dry run, evidence report; X-A01–04. |

## Merge gates
A: T01–05 DIY working independently. B: T06–09 field visit reuses same application. C: T10–12 lender policy and ranking works on existing cases. D: T13–14 integrated release. Do not defer security or UI until D. Mark feature flags off if incomplete. After each gate update coverage status to tested only with actual test output.

## Initial agent prompt
Read original AGENTS.md, BRD and VS-01 specs, then this release pack. Run R02-T00 only. Inspect actual code and tests, verify fixtures, map proposed contracts to existing implementation, identify media/earphone and migration blockers, and report evidence. Do not scaffold deferred VS-02, VS-05 or VS-07 features. Once T00 passes, implement in merge gates, with tests and UI screenshots at every gate; preserve all legacy behavior.
