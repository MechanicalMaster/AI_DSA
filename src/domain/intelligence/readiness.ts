import { acceptedCatalogDocumentsIn, publishedCatalogDraftsIn } from "../lender-catalog/matches";
import type pg from "pg";
import { intakeIn } from "../borrower-profile/intake";
import type { profileIn } from "../borrower-profile/service";
import { inputs } from "../onboarding/service";
import { borrowerReadiness, requirementBasis, type Requirement } from "./ledger";

type Intake = Awaited<ReturnType<typeof intakeIn>>;
type Inputs = Awaited<ReturnType<typeof inputs>>;
type Profile = Awaited<ReturnType<typeof profileIn>>;

const documents = {
  FINANCIALS: { label: "Financial statements", reason: "The team uses these to assess business performance." },
  BANK: { label: "Bank statements", reason: "At least six consecutive complete months are needed for initial review." },
  GST: { label: "GST report", reason: "The team uses this to check the trading activity of your selected registration." },
};

export async function requirementsIn(db: pg.Client, id: string, saved: Profile, legacy: Inputs, intake: Intake, editable: boolean) {
  const reviews = await acceptedCatalogDocumentsIn(db, id);
  const deferred = (await db.query<{ id: string; basis: string }>(`
    SELECT payload->>'requirementId' AS id, payload->>'basis' AS basis FROM workflow_events
    WHERE application_id=$1 AND type='borrower.requirement_deferred'
  `, [id])).rows;
  const items: Requirement[] = [];
  const item = (data: Omit<Requirement, "entity" | "period" | "required" | "burden" | "owner" | "sources"> &
    Partial<Pick<Requirement, "period" | "owner" | "sources" | "burden">>) => {
    items.push({ entity: id, period: "CURRENT", required: true, burden: 1, owner: "BORROWER", sources: [], ...data });
  };
  item({
    id: "profile", label: "Business profile", section: "identity", phase: "BLOCKER", priority: 0,
    question: "Can you confirm your business details?", reason: "We need the business profile to identify this application.",
    status: saved?.completed ? "CONFIRMED" : saved ? "PROPOSED" : "MISSING", sources: saved ? [saved.id] : [],
  });

  const funding = saved?.profile.funding;
  const cc = legacy.candidates.filter(candidate => candidate.field === "cc_limit" || candidate.field === "cc_outstanding");
  const ccConflict = (["cc_limit", "cc_outstanding"] as const).some(field => {
    const values = cc.filter(candidate => candidate.field === field).map(candidate => candidate.value);
    const declaration = legacy.confirmed[field];
    return new Set(declaration === undefined ? values : [...values, declaration]).size > 1;
  });
  item({
    id: "funding", label: "Funding request", section: "funding", phase: "FINANCING", priority: 1,
    question: "What amount of funding does your business need, and what will it be used for?",
    reason: "Your request helps the team understand the purpose of the application.",
    status: funding || legacy.confirmed.requested_amount && legacy.confirmed.funding_purpose ? "CONFIRMED" : "MISSING",
    sources: funding && saved ? [saved.id] : [],
  });
  item({
    id: "cash-credit", label: "Existing cash credit", section: "funding", phase: "FINANCING", priority: 2,
    question: ccConflict ? "Can you clarify the cash-credit amounts?" : "Does your business have an existing cash-credit facility?",
    reason: ccConflict ? "The saved figures differ and need confirmation." : "This helps the team understand existing borrowing.",
    status: ccConflict ? "CONFLICT" : funding && funding.ccStatus !== "UNKNOWN" ||
      legacy.confirmed.cc_limit !== undefined && legacy.confirmed.cc_outstanding !== undefined ? "CONFIRMED" :
      cc.length ? "PROPOSED" : "MISSING",
    sources: cc.map(candidate => candidate.id),
  });

  for (const [type, display] of Object.entries(documents)) {
    const files = intake.documents.filter(doc => (doc.type === "UNKNOWN" ? doc.declared_type : doc.type) === type);
    const ids: string[] = files.map(file => file.id);
    const conflict = intake.issues.some(issue => issue.documentId && ids.includes(issue.documentId));
    const parsed = intake.types.some(entry => entry.type === type && entry.processed);
    const processing = files.some(file => file.status === "QUARANTINED" ||
      file.status === "READY" && file.extraction_status === "PENDING");
    const status = conflict ? "CONFLICT" : parsed && reviews.some(review => ids.includes(review.id)) ? "REVIEWED" :
      parsed ? "CONFIRMED" : processing ? "PROCESSING" : files.length ? "PROPOSED" : "MISSING";
    item({
      id: type, ...display, section: "documents", phase: "BLOCKER", priority: 10, burden: 3,
      question: conflict ? `Can you check your ${display.label.toLowerCase()}?` : `Can you upload your ${display.label.toLowerCase()}?`,
      status, sources: ids, owner: processing || !conflict && files.length > 0 ? "TEAM" : "BORROWER",
    });
  }

  for (const entry of items) {
    if (!editable) entry.owner = "TEAM";
    entry.deferred = deferred.some(row => row.id === entry.id && row.basis === requirementBasis(entry));
  }
  return items;
}

// Called after the staff case or appointment assignment check has succeeded.
export async function caseReadinessIn(db: pg.Client, id: string) {
  const { profileIn } = await import("../borrower-profile/service");
  const { state, borrower_profile_ready } = (await db.query(
    "SELECT state,borrower_profile_ready FROM applications WHERE id=$1", [id],
  )).rows[0];
  const editable = ["ONBOARDING", "COLLECTING"].includes(state) ||
    Boolean(borrower_profile_ready && ["ASSESSING", "CREDIT_REVIEW"].includes(state));
  return borrowerReadiness(await requirementsIn(db, id, await profileIn(db, id), await inputs(db, id), await intakeIn(db, id), editable));
}


// Catalog publications describe prospective document requirements for this case's business.
// The current rule schema has a type and no period variant, so each type shares one evidence set.
export async function lenderReadinessIn(db: pg.Client, id: string, tenantId: string) {
  const drafts = await publishedCatalogDraftsIn(db, tenantId);
  const accepted = await acceptedCatalogDocumentsIn(db, id);
  const byType = new Map<string, Set<string>>();
  for (const { draft, row } of drafts) {
    for (const type of draft.documents) {
      const lenders = byType.get(type) ?? new Set<string>();
      lenders.add(row.lender_name);
      byType.set(type, lenders);
    }
  }
  return [...byType.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([type, lenders]) => ({
    type,
    label: documents[type as keyof typeof documents]?.label ?? "Bureau report",
    lenders: [...lenders].sort(),
    reviewed: accepted.some(document => document.type === type),
  }));
}
