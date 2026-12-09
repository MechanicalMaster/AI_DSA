import { EvidenceDrawer } from "../../../../components/evidence-drawer";
import { LenderMatrix } from "../../../../components/lender-matrix";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { currentFinancials } from "../../../../domain/financials/snapshots";
import { jobConnection } from "../../../../workflows/document-jobs";
import { evaluatePolicy } from "../../../../domain/policy/engine";
import {
  CaseContext,
  StatusBadge,
} from "../../../../components/case-workspace";
import { CatalogPreview } from "./catalog-preview";
import { reopen } from "./actions";

export default async function Policy({
  params,searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams:Promise<{days?:string;reviewError?:string}>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const query = await searchParams;
  const requestedDays = Number(query.days);
  const days = Number.isInteger(requestedDays)&&requestedDays>0&&requestedDays<=3650 ? requestedDays : 180;
  const current = await currentFinancials(app.id);
  const db = await jobConnection();
  try {
    const published = (
      await db.query(
        "SELECT * FROM policies ORDER BY version DESC,published_at DESC LIMIT 1",
      )
    ).rows[0];
    const evaluation =
      published && current.snapshot
        ? (
            await db.query(
              "SELECT * FROM evaluations WHERE analysis_id=$1 AND policy_id=$2 AND application_id=$3",
              [current.snapshot.id, published.id, app.id],
            )
          ).rows[0]
        : null;
    const result = evaluation?.results_json as
      ReturnType<typeof evaluatePolicy> | undefined;
    return (
      <main className="policy-workspace">
        <CaseContext
          id={app.id}
          name={app.borrowers.display_name}
          state={app.state}
        />
        <a href={"/applications/" + app.id}>Application detail</a>
        <h1>Preliminary lender policy match</h1>
        <p>
          {app.borrowers.display_name} · {app.state}
        </p>
        <p>
          <a href={"/applications/" + app.id + "/financials"}>
            Financial workbench
          </a>{" "}
          · <a href={"/applications/" + app.id + "/credit"}>Credit review</a>
        </p>
        <section className="workspace-panel">
          {published ? (
            <>
              <h2>{published.lender_name}</h2>
              <p>
                {published.product} · Policy version {published.version} ·
                Published {published.published_at.toISOString()}
              </p>
              <p>
                Synthetic policy. Indicative terms: annual rate{" "}
                {published.terms_json.annual_rate_pct}%, tenor{" "}
                {published.terms_json.tenor_days} days.
              </p>
            </>
          ) : (
            <p>
              Seeded policy is unavailable. Run the local seed command after
              migration.
            </p>
          )}
        </section>
        <section className="workspace-panel">
          {result ? (
            <>
              <h2>
                {result.decision === "PASS"
                  ? "All five hard rules pass"
                  : result.decision === "FAIL"
                    ? "Hard rule failure"
                    : "Incomplete policy inputs"}
              </h2>
              <p>
                Analysis {evaluation.analysis_id}. Credit review and separate
                approval remain required.
              </p>
              <LenderMatrix label="Lender policy hard rules">
                <thead>
                  <tr>
                    <th>Rule</th>
                    <th>Field</th>
                    <th>Requirement</th>
                    <th>Observed</th>
                    <th>Result</th>
                    <th>Source</th>
                  </tr>
                </thead>
                <tbody>
                  {result.results.map((rule) => (
                    <tr key={rule.id}>
                      <th scope="row">{rule.id}</th>
                      <td>{rule.field}</td>
                      <td>
                        {rule.op} {JSON.stringify(rule.threshold)}
                      </td>
                      <td>{rule.observed ?? "Unknown"}</td>
                      <td>
                        <StatusBadge value={rule.result} />
                        <p>{rule.reason}</p>
                      </td>
                      <td>
                        {rule.sources.length
                          ? <EvidenceDrawer title={rule.id + " · " + rule.field}>{rule.sources.map((source) => (
                              <p key={source.factId}>
                                <a
                                  href={
                                    "/documents/" +
                                    source.documentId +
                                    "/pages/" +
                                    source.page
                                  }
                                >
                                  {source.key} {source.period} · page{" "}
                                  {source.page}
                                </a>
                              </p>
                            ))}</EvidenceDrawer>
                          : "Reviewed input required"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </LenderMatrix>
            </>
          ) : (
            <p>
              Current policy evaluation is pending. Recalculate in the financial
              workbench after reviewing inputs.
            </p>
          )}
        </section>
        <CatalogPreview actorId={staff.id} id={app.id} analyst={staff.role==="ANALYST"} days={days} reviewError={query.reviewError} />
        {(app.state === "HOLD" || app.state === "REJECTED") &&
          staff.role === "ANALYST" &&
          app.analyst_id === staff.id && (
            <form action={reopen}>
              <input type="hidden" name="applicationId" value={app.id} />
              <input type="hidden" name="expectedVersion" value={app.version} />
              <button>Reopen for review</button>
            </form>
          )}
        <p>
          <a href={"/applications/" + app.id + "/policy"}>
            Refresh policy match
          </a>
        </p>
      </main>
    );
  } finally {
    await db.end();
  }
}
