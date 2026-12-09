import { Button } from "../../components/ui/button";
import type { Candidate } from "../../domain/onboarding/plan";
import { definitions } from "../../domain/onboarding/definitions";

export type FundingField = "requested_amount" | "cc_limit" | "cc_outstanding";
export type FundingCandidate = Candidate & { field: FundingField };
const fundingFields = new Set<string>(["requested_amount", "cc_limit", "cc_outstanding"]);
export function isFundingCandidate(candidate: Candidate): candidate is FundingCandidate {
  return fundingFields.has(candidate.field);
}

export function DocumentProposals({ candidates, selected, apply }: {
  candidates: FundingCandidate[];
  selected: Partial<Record<FundingField, string>>;
  apply: (candidate: FundingCandidate) => void;
}) {
  if (!candidates.length) return null;
  return <details className="journey-demo">
    <summary>Review suggestions from your PDFs ({candidates.length})</summary>
    <p>Suggestions are shown in rupees. Excerpts keep the values as printed. Review each suggestion before saving.</p>
    <ul>{candidates.map(candidate => <li key={candidate.id} className="journey-file">
      <strong>{definitions[candidate.field].label} · INR {candidate.value}</strong>
      <small>Original page {candidate.page} · {candidate.quote}</small>
      <Button type="button" variant="outline" onClick={() => apply(candidate)}
        aria-pressed={selected[candidate.field] === candidate.id}>Use this value</Button>
    </li>)}</ul>
  </details>;
}
