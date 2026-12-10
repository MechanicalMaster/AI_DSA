export const bureauFields = {
  consumer_score: { label: "Reviewed consumer score", unit: "POINTS", kind: "number" },
  commercial_rank: { label: "Reviewed commercial rank", unit: "MOCK_RANK_1_10", kind: "number" },
  commercial_report_fresh: { label: "Current reviewed commercial report", unit: "TEXT", kind: "text" },
  bureau_outstanding_inr: { label: "Reconciled bureau outstanding", unit: "INR", kind: "number" },
  bureau_overdue_inr: { label: "Reconciled bureau overdue", unit: "INR", kind: "number" },
} as const;
export type BureauField = keyof typeof bureauFields;
export function isBureauField(field: string): field is BureauField {
  return Object.hasOwn(bureauFields, field);
}
