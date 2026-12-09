export type RequirementStatus =
  "MISSING" | "PROCESSING" | "PROPOSED" | "CONFIRMED" | "REVIEWED" | "CONFLICT" | "NOT_APPLICABLE";

export type Requirement = {
  id: string;
  entity: string;
  period: string;
  label: string;
  required: boolean;
  status: RequirementStatus;
  owner: "BORROWER" | "TEAM";
  question: string;
  reason: string;
  phase: "BLOCKER" | "FINANCING" | "OPTIONAL";
  priority: number;
  burden: number;
  section: "identity" | "funding" | "documents";
  sources: string[];
  internal?: boolean;
  deferred?: boolean;
};

const captured = new Set<RequirementStatus>(["CONFIRMED", "REVIEWED"]);
const pending = new Set<RequirementStatus>(["MISSING", "PROPOSED", "CONFLICT"]);

function tier(item: Requirement) {
  if (item.required && item.phase === "BLOCKER" && item.status !== "CONFLICT") return 0;
  if (item.status === "CONFLICT") return 1;
  return item.phase === "FINANCING" ? 2 : 3;
}

export function nextQuestion(items: Requirement[]) {
  return items.filter(item => item.owner === "BORROWER" && !item.internal && !item.deferred && pending.has(item.status))
    .sort((a, b) => tier(a) - tier(b) || a.priority - b.priority || a.burden - b.burden ||
      (a.id < b.id ? -1 : Number(a.id > b.id)))[0] ?? null;
}

export function requirementBasis(item: Requirement) {
  return JSON.stringify([item.status, [...item.sources].sort()]);
}

export function progress(items: Requirement[]) {
  const applicable = items.filter(item => item.required && item.status !== "NOT_APPLICABLE");
  return {
    required: applicable.length,
    captured: applicable.filter(item => captured.has(item.status)).length,
    reviewed: applicable.filter(item => item.status === "REVIEWED").length,
  };
}

export function borrowerReadiness(items: Requirement[]) {
  const visible = items.filter(item => !item.internal && item.status !== "NOT_APPLICABLE");
  const next = nextQuestion(visible);
  return {
    progress: progress(visible),
    next: next ? { id: next.id, question: next.question, reason: next.reason, section: next.section } : null,
    items: visible.map(({ id, label, status, owner, deferred, section }) => ({ id, label, status, owner, deferred, section })),
  };
}
