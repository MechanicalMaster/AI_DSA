import type { borrowerReadiness, RequirementStatus } from "../domain/intelligence/ledger";

type Readiness = ReturnType<typeof borrowerReadiness>;

const labels: Record<RequirementStatus, string> = {
  MISSING: "Still needed",
  PROCESSING: "Processing",
  PROPOSED: "Needs confirmation",
  CONFIRMED: "Captured",
  REVIEWED: "Reviewed",
  CONFLICT: "Needs clarification",
  NOT_APPLICABLE: "Not applicable",
};

export function ApplicationReadiness({ readiness, linkSections = false }: { readiness: Readiness; linkSections?: boolean }) {
  const { progress, items } = readiness;
  return <>
    <p>{progress.captured} of {progress.required} required items captured · {progress.reviewed} reviewed</p>
    {(["BORROWER", "TEAM"] as const).map(owner => {
      const group = items.filter(item => item.owner === owner && !["CONFIRMED", "REVIEWED"].includes(item.status));
      return group.length > 0 && <div key={owner}>
        <h3>{owner === "BORROWER" ? "Applicant action" : "Team action"}</h3>
        <ul>
          {group.map(item => <li key={item.id}>
            {linkSections && owner === "BORROWER" ? <a href={'#' + item.section}>{item.label}</a> : item.label}
            {" · " + labels[item.status]}{item.deferred && " · Deferred"}
          </li>)}
        </ul>
      </div>;
    })}
  </>;
}
