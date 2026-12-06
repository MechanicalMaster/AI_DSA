import { FileText, ArrowRight, AlertTriangle } from "lucide-react";
import { CaseNavigation } from "./shell-navigation";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import type { ReactNode } from "react";
export function StatusBadge({
  value,
  label,
}: {
  value: string;
  label?: string;
}) {
  const tone = ["REJECTED", "FAIL", "FAILED"].includes(value)
    ? "danger"
    : ["HOLD", "MANUAL_REVIEW", "UNKNOWN_DELIVERY", "UNKNOWN"].includes(value)
      ? "warning"
      : ["CREDIT_APPROVED", "CAM_APPROVED", "PARSED", "RESOLVED"].includes(
            value,
          )
        ? "success"
        : [
              "ASSESSING",
              "COLLECTING",
              "ONBOARDING",
              "PENDING",
              "QUARANTINED",
            ].includes(value)
          ? "info"
          : "neutral";
  return (
    <span className={"status-badge badge-" + tone}>
      <span aria-hidden="true" className="badge-dot" />
      {label ?? value.replaceAll("_", " ")}
    </span>
  );
}
export function CaseHeader({
  id,
  name,
  state,
  analyst,
  version,
  admin = false,
}: {
  id: string;
  name: string;
  state: string;
  analyst?: string | null;
  version: number;
  admin?: boolean;
}) {
  return (
    <>
      <div className="case-heading">
        <div>
          <p className="eyebrow">Borrower 360 / Application workspace</p>
          <h1>{name}</h1>
          <div className="case-meta">
            <StatusBadge value={state} />
            <span>{analyst ?? "Unassigned analyst"}</span>
            <span>Version {version}</span>
          </div>
        </div>
        {admin && (
          <a
            className="secondary-action"
            href={"/applications/" + id + "/invitation"}
          >
            Borrower invitation <ArrowRight size={15} aria-hidden="true" />
          </a>
        )}
      </div>
      <CaseNavigation id={id} />
    </>
  );
}
const stages = [
  { label: "Intake", states: ["DRAFT", "ONBOARDING", "COLLECTING"] },
  { label: "Assessment", states: ["ASSESSING"] },
  { label: "Credit review", states: ["CREDIT_REVIEW", "CREDIT_APPROVED"] },
  { label: "CAM", states: ["CAM_DRAFT", "CAM_APPROVED"] },
  { label: "Submission", states: ["SUBMITTED"] },
];
export function ApplicationProgress({ state }: { state: string }) {
  return (
    <section className="application-progress" aria-label="Application progress">
      <div className="progress-caption">
        <span>APPLICATION PROGRESS</span>
        <span>Current state: {state.replaceAll("_", " ")}</span>
      </div>
      <ol>
        {stages.map((stage, i) => (
          <li
            key={stage.label}
            aria-current={stage.states.includes(state) ? "step" : undefined}
          >
            <span className="step-number">{i + 1}</span>
            {stage.label}
          </li>
        ))}
      </ol>
      {["HOLD", "REJECTED"].includes(state) && (
        <p className="branch-state">
          <AlertTriangle size={15} aria-hidden="true" />
          {state === "HOLD"
            ? "On hold — review the financial inputs and credit findings."
            : "Rejected — inspect the policy evaluation and existing review history."}
        </p>
      )}
    </section>
  );
}
export function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return (
    <Card className="metric-card">
      <CardHeader>
        <p className="metric-label">{label}</p>
      </CardHeader>
      <CardContent>
        <div className="metric-value">{value}</div>
        <p className="metric-detail">{detail}</p>
      </CardContent>
    </Card>
  );
}
// Group decimal strings without a floating-point conversion.
export function MoneyValue({ value }: { value: string | null | undefined }) {
  if (value == null) return <>Unknown</>;
  const match = /^(-?)(\d+)(\.\d+)?$/.exec(value);
  if (!match) return <>{value}</>;
  const [, sign, whole, fraction = ".00"] = match;
  const last = whole.slice(-3),
    head = whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return (
    <span className={sign ? "negative-money" : ""}>
      {sign}₹{head ? head + "," : ""}
      {last}
      {fraction}
    </span>
  );
}
export function EmptyState({
  title,
  children,
}: {
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <FileText size={24} strokeWidth={1.5} aria-hidden="true" />
      <p className="font-medium text-foreground">{title}</p>
      {children && <p>{children}</p>}
    </div>
  );
}
export function CaseContext({
  id,
  name,
  state,
}: {
  id: string;
  name: string;
  state: string;
}) {
  return (
    <>
      <div className="case-context">
        <div>
          <p className="eyebrow">Borrower 360</p>
          <a href={"/applications/" + id}>{name}</a>
        </div>
        <StatusBadge value={state} />
      </div>
      <CaseNavigation id={id} />
    </>
  );
}
