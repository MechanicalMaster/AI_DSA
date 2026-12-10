import {
  CaseContext,
  StatusBadge,
} from "../../../../components/case-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { Prisma } from "../../../../generated/prisma/client";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { jobConnection } from "../../../../workflows/document-jobs";
import { VarianceResult } from "../../../../domain/credit/variance";
import { resolve, markReviewed } from "./actions";
import { Upload } from "../upload";

export default async function Credit({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const db = await jobConnection();
  try {
    const assessment = (
      await db.query(
        "SELECT result_json FROM credit_assessments WHERE application_id=$1 ORDER BY created_at DESC,analysis_id DESC LIMIT 1",
        [app.id],
      )
    ).rows[0]?.result_json as VarianceResult | undefined;
    const findings = (
      await db.query(
        `SELECT f.*,q.id AS query_id,q.question FROM credit_findings f JOIN credit_queries q ON q.finding_id=f.id WHERE f.application_id=$1 ORDER BY f.created_at`,
        [app.id],
      )
    ).rows;
    const documents = (
      await db.query(
        `SELECT d.*,EXISTS(SELECT 1 FROM document_reviews r WHERE r.document_id=d.id AND r.source_hash=d.sha256) AS reviewed
      FROM documents d WHERE d.application_id=$1 AND d.status='READY' AND d.extraction_status='PARSED' AND d.type NOT IN ('COMPOSITE','BUREAU')
      AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))`,
        [app.id],
      )
    ).rows;
    const clarifications = (
      await db.query(
        `SELECT e.id,e.quote FROM facts f JOIN evidence e ON e.id=f.evidence_id
      JOIN documents d ON d.id=e.document_id WHERE f.application_id=$1 AND f.key='reconciliation_adjustment'
      AND f.origin='EXTRACTED' AND d.type='RECONCILIATION' AND d.status='READY' AND d.extraction_status='PARSED'
      AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))`,
        [app.id],
      )
    ).rows;
    const resolutions = (
      await db.query(
        "SELECT * FROM query_resolutions WHERE application_id=$1 ORDER BY created_at",
        [app.id],
      )
    ).rows;
    const approvals = (
      await db.query(
        "SELECT kind,status,invalidated_at FROM approvals WHERE application_id=$1 ORDER BY created_at",
        [app.id],
      )
    ).rows;
    return (
      <main className="credit-workspace">
        <CaseContext
          id={app.id}
          name={app.borrowers.display_name}
          state={app.state}
        />
        <a href={"/applications/" + app.id}>Application detail</a>
        <h1>Credit review</h1>
        <p>
          {app.borrowers.display_name} · {app.state}
        </p>
        <p>
          <a href="/credit">Analyst query queue</a> ·{" "}
          <a href={"/applications/" + app.id + "/financials"}>
            Financial workbench
          </a>
        </p>
        {!app.current_analysis_id && (
          <p>Current comparison is pending. Refresh after analysis finishes.</p>
        )}
        {(await searchParams).status === "failed" && (
          <p role="alert">
            Resolution or review failed. Check reason, current evidence and case
            version.
          </p>
        )}
        {(await searchParams).status === "resolved" && (
          <p role="status">Resolution recorded. Recalculation is queued.</p>
        )}
        <section className="workspace-panel">
          <h2>GST and audited revenue</h2>
          {assessment ? (
            <dl>
              <dt>Period</dt>
              <dd>{assessment.period ?? "Unknown"}</dd>
              <dt>Raw variance (INR)</dt>
              <dd>{assessment.amount ?? "Unknown"}</dd>
              <dt>Raw variance</dt>
              <dd>
                {assessment.fraction === null
                  ? "Unknown"
                  : new Prisma.Decimal(assessment.fraction)
                      .mul(100)
                      .toFixed(6) + "%"}
              </dd>
              <dt>Threshold</dt>
              <dd>Absolute variance strictly greater than 5%</dd>
            </dl>
          ) : (
            <p>Awaiting aligned source documents.</p>
          )}
          {assessment?.sources.map((source) => (
            <p key={source.id}>
              {source.key} {source.period} ·{" "}
              <a
                href={
                  "/documents/" + source.documentId + "/pages/" + source.page
                }
              >
                Source page {source.page}
              </a>{" "}
              ·{" "}
              <a href={"/api/documents/" + source.documentId + "/view"}>
                Download source PDF
              </a>
            </p>
          ))}
        </section>
        <section className="workspace-panel">
          <h2>Internal queries</h2>
          {findings.map((finding) => (
            <section key={finding.id}>
              <h3>
                {finding.severity} · <StatusBadge value={finding.status} />
              </h3>
              <p>{finding.question.replace(" and provide a reconciliation PDF.",". A reconciliation PDF is optional; an analyst comment can resolve this query.")}</p>
              {staff.role === "ANALYST" &&
                app.analyst_id === staff.id &&
                finding.status !== "RESOLVED" && (
                  <form action={resolve}>
                    <input type="hidden" name="applicationId" value={app.id} />
                    <input
                      type="hidden"
                      name="queryId"
                      value={finding.query_id}
                    />
                    <input
                      type="hidden"
                      name="expectedVersion"
                      value={app.version}
                    />
                    <p>
                      <label>
                        Resolution explanation{" "}
                        <textarea
                          name="reason"
                          required
                          minLength={10}
                          maxLength={2000}
                        />
                      </label>
                    </p>
                    <p>
                      <label>
                        Reconciliation evidence{" "}
                        <select name="evidenceId">
                          <option value="">No document — resolve with analyst comment</option>
                          {clarifications.map((e) => (
                            <option key={e.id} value={e.id}>
                              {e.quote.slice(0, 160)}
                            </option>
                          ))}
                        </select>
                      </label>
                    </p>
                    <button
                      disabled={
                        !app.current_analysis_id
                      }
                    >
                      Resolve internal query
                    </button>
                  </form>
                )}
            </section>
          ))}
          {!findings.length && <p>No material finding recorded yet.</p>}
        </section>
        <section className="workspace-panel">
          <h2>Clarification PDF</h2>
          <Upload applicationId={app.id} />
          <p>
            <a href={"/applications/" + app.id + "/credit"}>
              Refresh credit review
            </a>
          </p>
        </section>
        <section className="workspace-panel">
          <h2>Document review</h2>
          {documents.map((d) => (
            <section className="document-review-row" key={d.id}>
              <p>
                {d.type} · {d.id} · {d.reviewed ? "Reviewed" : "Review pending"}
              </p>
              <a href={"/api/documents/" + d.id + "/view"}>Download document</a>
              {!d.reviewed && staff.role === "ANALYST" && (
                <form action={markReviewed}>
                  <input type="hidden" name="applicationId" value={app.id} />
                  <input type="hidden" name="documentId" value={d.id} />
                  <input
                    type="hidden"
                    name="expectedVersion"
                    value={app.version}
                  />
                  <button>Mark document reviewed</button>
                </form>
              )}
            </section>
          ))}
        </section>
        <section className="workspace-panel">
          <h2>Resolution history</h2>
          {resolutions.map((r) => (
            <p key={r.id}>
              {r.reason} · {r.resolution_method==='COMMENT'?'Resolved by analyst comment; raw variance retained (no numeric reconciliation).':`Accepted adjustment INR ${r.adjustment_inr} · residual INR ${r.residual_inr}`}
            </p>
          ))}
        </section>
        <section className="workspace-panel">
          <h2>Approval history</h2>
          {approvals.map((a, i) => (
            <p key={i}>
              {a.kind} · {a.status}
              {a.invalidated_at
                ? " · invalidated " + a.invalidated_at.toISOString()
                : ""}
            </p>
          ))}
        </section>
      </main>
    );
  } finally {
    await db.end();
  }
}
