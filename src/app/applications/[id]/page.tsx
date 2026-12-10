import { mockBureauEnabled } from "../../../domain/bureau/service";
import type { handoffBriefIn } from "../../../domain/intelligence/readiness";
import { ApplicationReadiness } from "../../../components/application-readiness";
import { caseReadinessIn, lenderReadinessIn } from "../../../domain/intelligence/readiness";
import { release02Features } from "../../../domain/release02/features";
import type {Profile} from "../../../domain/borrower-profile/types";
import { DocumentProcessing } from "../../../components/document-processing";
import { BankMonthlySummary } from "../../../components/bank-monthly-summary";
import { bankSummariesIn } from "../../../domain/banking/read";
import { jobConnection } from "../../../workflows/document-jobs";
import {
  CaseHeader,
  ApplicationProgress,
  MetricCard,
  MoneyValue,
  EmptyState,
  StatusBadge,
} from "../../../components/case-workspace";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "../../../components/ui/card";
import { ArrowRight, FileText, Clock3, ListChecks } from "lucide-react";
import { currentFinancials } from "../../../domain/financials/snapshots";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../server/staff";
import { visibleCase } from "../../../domain/applications/cases";

import { database } from "../../../server/db";
import { chooseFact, chooseFactGroup, assignAnalyst, retryDocumentInspection, confirmGstin } from "./actions";
import { Upload } from "./upload";

export default async function CaseDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ review?: string;selected?:string;skipped?:string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const bankDb=await jobConnection();
  let bankSummaries, readiness, lenderRequirements;
  try {
    bankSummaries = await bankSummariesIn(bankDb, app.id);
    const { INTELLIGENCE_02A, LENDER_V2 } = release02Features();
    readiness = INTELLIGENCE_02A ? await caseReadinessIn(bankDb, app.id) : null;
    lenderRequirements = INTELLIGENCE_02A && LENDER_V2 ? await lenderReadinessIn(bankDb, app.id, app.tenant_id) : [];
  } finally {
    await bankDb.end();
  }
  const profileRevision=await database().borrower_profile_revisions.findFirst({where:{application_id:app.id},orderBy:{revision:"desc"}});
  const profile=profileRevision?.payload as unknown as Profile|undefined;
  const documents = await database().documents.findMany({
    where: { application_id: app.id },
    include: { document_reviews: true },
    orderBy: { created_at: "asc" },
  });
  const facts = await database().facts.findMany({
    where: { application_id: app.id, origin: "EXTRACTED" },
    include: { evidence: true, model_runs: true },
    orderBy: { created_at: "asc" },
  });
  const declarations = await database().facts.findMany({
    where: { application_id: app.id, origin: "DECLARED" },
    include: { evidence: true },
    orderBy: { created_at: "asc" },
  });
  const identity = declarations.filter(f=>f.key==="gstin"&&f.period==="CURRENT").at(-1)?.value_json as {value?:string}|undefined;
  const identityEditable = ["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state);
  const query=await searchParams;
  const identityFailed = query.review === "identity-failed";
  const help = await database().borrower_help_requests.findMany({
    where: { application_id: app.id },
    orderBy: { created_at: "desc" },
  });
  const selections = await database().fact_selections.findMany({
    where: { application_id: app.id },
    include: { facts: true },
  });
  const analysts =
    staff.role === "ADMIN"
      ? await database().user.findMany({
          where: { tenantId: staff.tenantId, active: true, role: "ANALYST" },
        })
      : [];
  const { snapshot } = await currentFinancials(app.id);
  const result = snapshot?.result;
  const previousAnalysis = !snapshot
    ? await database().analyses.findFirst({
        where: { application_id: app.id },
        select: { id: true },
      })
    : null;
  const tasks = await database().manual_tasks.findMany({
    where: { application_id: app.id, status: "OPEN" },
    orderBy: { created_at: "desc" },
  });
  const findings = await database().credit_findings.findMany({
    where: { application_id: app.id, status: { not: "RESOLVED" } },
    include: { credit_queries: true },
  });
  const currentDocuments=documents.filter(d=>!documents.some(n=>n.replaces_id===d.id||d.parent_id!==null&&n.replaces_id===d.parent_id));
  const blockedDocuments=currentDocuments.some(d=>d.status==="MANUAL_REVIEW"||d.status==="REJECTED"||d.extraction_status==="MANUAL_REVIEW");
  const pendingDocuments=currentDocuments.some(d=>d.status==="QUARANTINED"||d.status==="READY"&&d.extraction_status==="PENDING");
  const next =
    app.state === "SUBMITTED"
      ? {
          href: "/applications/" + app.id + "/cam",
          title: "Inspect submission evidence",
          detail:
            "Review the pinned CAM, provider acceptance and attachment receipt separately.",
        }
      : ["CREDIT_APPROVED", "CAM_DRAFT", "CAM_APPROVED"].includes(app.state)
        ? {
            href: "/applications/" + app.id + "/cam",
            title: "Review the CAM workspace",
            detail:
              "Inspect the current revision, approvals and sharing consent before any submission.",
          }
        : !app.analyst_id
          ? {
              href: "#assignment",
              title: "Assign an analyst",
              detail:
                "An assigned analyst reviews source evidence and financial assumptions.",
            }
          : !documents.length
            ? {
                href: "#documents",
                title: "Collect source documents",
                detail:
                  "Upload financials, bank statements and GST returns to begin assessment.",
              }
            : blockedDocuments
              ? {href:"#documents",title:"Resolve document processing blockers",detail:"Extraction or inspection needs attention. Check the failure reason before retrying; there are no usable facts from blocked files."}
            : pendingDocuments
              ? {href:"#documents",title:"Track document processing",detail:"Source processing is queued or running. Wait for validated extraction before selecting evidence."}
            : !facts.length
              ? {href:"#documents",title:"Obtain validated source facts",detail:"No extracted facts are available for review. Check the source documents and their processing status."}
            : !selections.length
              ? {
                  href: "#source-facts",
                  title: "Review extracted evidence",
                  detail:
                    "Source facts need analyst selection before they enter the financial analysis.",
                }
              : findings.length
                ? {
                    href: "/applications/" + app.id + "/credit",
                    title: "Review outstanding credit queries",
                    detail:
                      "Resolve findings with source evidence in the credit review workspace.",
                  }
                : {
                    href: "/applications/" + app.id + "/financials",
                    title: "Review financial analysis",
                    detail:
                      "Check the current snapshot, assumptions and source inputs before proceeding.",
                  };
  const factGroupData=(['FINANCIALS','BANK','GST','OTHER'] as const).map(group=>({group,items:facts.filter(f=>{const type=documents.find(d=>d.id===f.evidence?.document_id)?.type;return group==='OTHER'?!['FINANCIALS','BANK','GST'].includes(type??''):type===group;})})).filter(g=>g.items.length);
  return (
    <main className="borrower-360">
      {profile&&<Card><CardHeader><CardTitle>Business profile · Synthetic lookup</CardTitle></CardHeader><CardContent><p>{profileRevision?.completed?"Borrower-confirmed profile":"Draft profile — confirmation pending"}. This is demo registry data, not verified KYC.</p><dl className="borrower-answer-grid"><div><dt>Firm name</dt><dd>{profile.businessName??"Not selected"}</dd></div><div><dt>PAN holder</dt><dd>{profile.identity.holderName} · {profile.identity.constitution}</dd></div><div><dt>GSTIN</dt><dd>{profile.selectedGstin??"Not selected"}</dd></div><div><dt>Registration</dt><dd>{profile.identity.registration?.number??"Not applicable"}</dd></div><div><dt>Address</dt><dd>{profile.location?`${profile.location.address}, ${profile.location.city} ${profile.location.pin}`:"Not saved"}{profile.location?.source==='browser'&&" · Browser coordinates captured; synthetic address suggestion"}</dd></div><div><dt>Partners</dt><dd>{profile.partners.length?profile.partners.map(p=>`${p.name} (DOB ${p.dob})`).join('; '):"None required / not added"}</dd></div><div><dt>Funding</dt><dd>{profile.funding?`${profile.funding.purpose} · INR ${profile.funding.requestedAmount} · CC ${profile.funding.ccStatus}`:"Not saved"}</dd></div></dl></CardContent></Card>}
      <CaseHeader
        id={app.id}
        name={app.borrowers.display_name}
        state={app.state}
        analyst={app.users?.authSubject}
        version={app.version}
        admin={staff.role === "ADMIN"}
      />
      <ApplicationProgress state={app.state} />
      {release02Features().INTELLIGENCE_02A && app.analyst_id===staff.id && <p><a href={`/applications/${app.id}/copilot`}>Open analyst copilot</a></p>}
      {mockBureauEnabled() && app.analyst_id===staff.id && <p><a href={`/applications/${app.id}/bureau`}>Open synthetic bureau</a></p>}
      {readiness && <Card>
        <CardHeader><CardTitle>Application readiness</CardTitle></CardHeader>
        <CardContent>
          <ApplicationReadiness readiness={readiness}/>
          {lenderRequirements.length > 0 && <details>
            <summary>Prospective lender document requirements</summary>
            <ul>{lenderRequirements.map(requirement => <li key={requirement.type}>
              {requirement.label} · {requirement.reviewed ? "Reviewed evidence available" : "Reviewed evidence needed"}
              <small> · {requirement.lenders.join(", ")}</small>
            </li>)}</ul>
          </details>}
        </CardContent>
      </Card>}
      <Card id="borrower-identity">
        <CardHeader><CardTitle>Borrower identity</CardTitle></CardHeader>
        <CardContent>
          <p>Borrower: {app.borrowers.display_name} · Confirmed GSTIN: {identity?.value ?? "Not confirmed"}</p>
          <p>Confirm the GSTIN from the borrower or a separate registration record before processing the GST report. The report must match this GSTIN and the borrower name on its Entity Profile page.</p>
          {identityFailed && <p role="alert">Identity confirmation failed. Check the GSTIN format, independent source, confirmation and current application version.</p>}
          {identityEditable && <form action={confirmGstin}>
            <input type="hidden" name="applicationId" value={app.id} />
            <input type="hidden" name="expectedVersion" value={app.version} />
            <input type="hidden" name="requestId" value={crypto.randomUUID()} />
            <label htmlFor="profile-gstin">Confirmed borrower GSTIN</label>
            <input id="profile-gstin" name="gstin" defaultValue={identity?.value ?? ""} required maxLength={15} autoComplete="off" />
            <label htmlFor="gstin-source">Independent confirmation source</label>
            <input id="gstin-source" name="source" required minLength={10} maxLength={500} placeholder="Borrower confirmation or separate registration record" />
            <label><input type="checkbox" name="independentConfirmation" required /> I confirmed this GSTIN independently of the uploaded GST report.</label>
            <button type="submit">Confirm borrower GSTIN</button>
          </form>}
        </CardContent>
      </Card>
      <div className="section-caption">
        <h2>Financial summary</h2>
        <a href={"/applications/" + app.id + "/financials"}>
          Open financial workbench <ArrowRight size={14} aria-hidden="true" />
        </a>
      </div>
      {!snapshot && previousAnalysis && (
        <p className="delivery-warning">
          Previous analysis is stale for the current inputs. Review the changed
          documents and recalculate in the financial workbench. Historical
          approvals do not establish current readiness.
        </p>
      )}
      <div className="metrics-grid">
        <MetricCard
          label="Requested amount · INR"
          value={
            <MoneyValue
              value={
                snapshot
                  ? result?.recommendation.requested
                  : app.requested_amount?.toFixed(2)
              }
            />
          }
          detail={
            snapshot
              ? "Current saved analysis"
              : "Application metadata · assessment pending"
          }
        />
        <MetricCard
          label={
            "Reviewed revenue · " + (result?.currentPeriod ?? "FY pending")
          }
          value={
            <MoneyValue
              value={result?.spread.find((r) => r.key === "revenue")?.current}
            />
          }
          detail={
            snapshot
              ? "Analyst-selected source values · INR"
              : "Awaiting a current saved analysis"
          }
        />
        <MetricCard
          label="Indicative finance · INR"
          value={<MoneyValue value={result?.recommendation.amount} />}
          detail={
            result
              ? result.recommendation.decision.replaceAll("_", " ")
              : "Pending assessment · not lender approval"
          }
        />
        <MetricCard
          label="Minimum projected cash · INR"
          value={<MoneyValue value={result?.recommendation.minimumCash} />}
          detail={
            snapshot
              ? "180-day base forecast · saved snapshot"
              : "Awaiting reviewed assumptions"
          }
        />
      </div>
      <div className="case-columns">
        <div className="case-primary">
          <Card id="application-metadata">
            <CardHeader>
              <CardTitle>Application overview</CardTitle>
            </CardHeader>
            <CardContent>
              <dl>
                <dt>Application ID</dt>
                <dd>{app.id}</dd>
                <dt>State</dt>
                <dd>{app.state}</dd>
                <dt>Version</dt>
                <dd>{app.version}</dd>
                <dt>Assigned analyst</dt>
                <dd>{app.users?.authSubject ?? "Unassigned"}</dd>
                <dt>Requested amount</dt>
                <dd>
                  {app.requested_amount
                    ? "INR " + app.requested_amount.toFixed(2)
                    : "Unknown"}
                </dd>
              </dl>
              {staff.role === "ADMIN" && (
                <form
                  id="assignment"
                  className="inline-form"
                  action={assignAnalyst}
                >
                  <input type="hidden" name="applicationId" value={app.id} />
                  <input
                    type="hidden"
                    name="expectedVersion"
                    value={app.version}
                  />
                  <label>
                    Analyst{" "}
                    <select name="analystId">
                      {analysts.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.authSubject}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button>Assign analyst</button>
                </form>
              )}
              {(await searchParams).review === "failed" && (
                <p role="alert">
                  Fact selection failed. Refresh the case and check source
                  evidence, confidence and analyst assignment.
                </p>
              )}
              <p className="supporting-link">
                <a href={"/api/applications/" + app.id + "/placeholder"}>
                  Download placeholder PDF
                </a>{" "}
                · Draft record only, not a completed CAM.
              </p>
            </CardContent>
          </Card>
          <Card id="documents">
            <CardHeader>
              <CardTitle>Documents</CardTitle>
              <p className="text-muted-foreground">
                {documents.length} uploaded ·{" "}
                {documents.filter((d) => d.status === "READY").length} scanned ·{" "}
                {
                  documents.filter((d) => d.extraction_status === "PARSED")
                    .length
                }{" "}
                extracted
              </p>
            </CardHeader>
            <CardContent>
              <p>
                PDF only, up to 20 MB and 100 pages. Files stay in quarantine
                until scanning and validation succeed.
              </p>
              <div className="upload-panel">
                <FileText size={22} aria-hidden="true" />
                <div>
                  <h3>Upload a source document</h3>
                  <p>Add a different PDF here. To correct an existing upload, use Replace this document on its card below.</p>
                </div>
                <Upload applicationId={app.id} />
              </div>
              <p>
                <a href={"/applications/" + app.id}>Refresh document status</a>
              </p>
              <BankMonthlySummary summaries={bankSummaries} sources />
              <DocumentProcessing canReplace={["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW","CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED","SUBMITTED"].includes(app.state)} applicationId={app.id} version={app.version} initial={currentDocuments.map(d=>({id:d.id,type:d.type,status:d.status,extraction_status:d.extraction_status,version:d.version,issue:d.issue,parent_id:d.parent_id,first_page:d.first_page,last_page:d.last_page}))}/>
              {currentDocuments.filter(d=>d.status==="MANUAL_REVIEW"&&/Inspection unavailable|Scan attempts exhausted/i.test(d.issue??"")).map(d=><form key={d.id} action={retryDocumentInspection}>
                <input type="hidden" name="applicationId" value={app.id}/><input type="hidden" name="documentId" value={d.id}/><input type="hidden" name="expectedVersion" value={app.version}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><button>Retry security checks</button>
              </form>)}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Borrower declarations</CardTitle>
            </CardHeader>
            <CardContent>
              <p>
                Confirmed by the borrower; analyst verification remains
                required.
              </p>
              {declarations.map((f) => (
                <p key={f.id}>
                  {f.key} · {(f.value_json as { value: string }).value} {f.unit}{" "}
                  · {f.status}
                </p>
              ))}
              {!declarations.length && (
                <p className="text-muted-foreground">
                  No borrower declarations recorded.
                </p>
              )}
            </CardContent>
          </Card>
          <Card id="source-facts">
            <CardHeader>
              <CardTitle>Extracted facts</CardTitle>
            </CardHeader>
            <CardContent>
              <p>
                Extraction mode{" "}
                {process.env.MODE === "live" ? "live model" : "recorded replay"}
                . Select facts after reviewing their source.
              </p>
              {query.review==='bulk-selected'&&<p role="status">Bulk selection complete: {Number(query.selected)||0} selected; {Number(query.skipped)||0} skipped or already selected.</p>}
              {query.review==='bulk-failed'&&<p role="alert">Bulk selection could not be saved. Refresh the case and check your assignment and the source documents.</p>}
              <p>Bulk selection preserves existing selections. Unknown, low-confidence, replaced or ambiguous source values are skipped; review these individually.</p>
              <div className="fact-group-actions">{factGroupData.map(({group,items})=><article key={group}><strong>{({FINANCIALS:'Financial facts',BANK:'Banking facts',GST:'GST facts',OTHER:'Other facts'})[group]}</strong><p>{items.length} extracted values</p>{staff.role==='ANALYST'&&<form action={chooseFactGroup}><input type="hidden" name="applicationId" value={app.id}/><input type="hidden" name="expectedVersion" value={app.version}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><input type="hidden" name="group" value={group}/><button>Select all eligible {group==='BANK'?'banking':group==='FINANCIALS'?'financial':group==='GST'?'GST':'other'} facts</button></form>}<a href={'#fact-group-'+group}>Review source evidence</a></article>)}</div>
              {facts.length ? (
                <div>{(['FINANCIALS','BANK','GST','OTHER'] as const).map(group=>{const grouped=facts.filter(f=>{const type=documents.find(d=>d.id===f.evidence?.document_id)?.type;return group==='OTHER'?!['FINANCIALS','BANK','GST'].includes(type??''):type===group;});if(!grouped.length)return null;return <section id={"fact-group-"+group} key={group} className="fact-group" aria-label={group+' facts'}><h3>{({FINANCIALS:'Financial facts',BANK:'Banking facts',GST:'GST facts',OTHER:'Other facts'})[group]} · {grouped.length} values</h3>
                <ul>
                  {grouped.map((fact) => {
                    const value = fact.value_json as {
                      value: string | null;
                      confidence: number;
                      derivation?: {method:string;inputs?:{key:string;period:string;page:number;value:string;unit:string;coefficient:number;factId?:string}[]};
                    };
                    const locator = fact.evidence?.locator as
                      { page?: number } | undefined;
                    const selected = selections.some(
                      (s) => s.facts.supersedes_id === fact.id,
                    );
                    return (
                      <li key={fact.id} id={"fact-"+fact.id}>
                        <p>
                          {fact.key} · {fact.period} ·{" "}
                          {value.value ?? "Unknown"} {fact.unit} ·{" "}
                          {Math.round(value.confidence * 100)}% confidence ·{" "}
                          {fact.model_runs?.mode}
                        </p>
                        {(fact.value_json as {derivation?:{method:string}}).derivation?.method === "bank-monthly-v1" && <p>Server-calculated monthly value from transaction rows; not a printed statement total.</p>}
                        {value.derivation?.method === "financial-normalization-v1" && <details>
                          <summary>Server-calculated financial subtotal · calculation inputs</summary>
                          <p>Calculated in INR from evidenced inputs. A calculated input links to its own source chain.</p>
                          <ul>{value.derivation.inputs?.map(input=><li key={input.key+input.period}>
                            {input.coefficient<0?"−":"+"} {input.key} · {input.period} · {input.value} {input.unit}{" "}
                            {input.factId && <a href={"#fact-"+input.factId}>View input fact</a>}{" "}
                            <a href={`/documents/${fact.evidence?.document_id}/pages/${input.page}`}>Input source page {input.page}</a>
                          </li>)}</ul>
                        </details>}
                        {fact.evidence && (
                          <>
                            <blockquote>{fact.evidence.quote}</blockquote>
                            <a
                              href={
                                "/documents/" +
                                fact.evidence.document_id +
                                "/pages/" +
                                locator?.page
                              }
                            >
                              Source page {locator?.page}
                            </a>
                          </>
                        )}
                        {selected ? (
                          <p>Selected by analyst</p>
                        ) : (
                          staff.role === "ANALYST" && (
                            <form action={chooseFact}>
                              <input
                                type="hidden"
                                name="applicationId"
                                value={app.id}
                              />
                              <input
                                type="hidden"
                                name="factId"
                                value={fact.id}
                              />
                              <input
                                type="hidden"
                                name="expectedVersion"
                                value={app.version}
                              />
                              <button
                                disabled={
                                  value.value === null || value.confidence < 0.9
                                }
                              >
                                Select fact
                              </button>
                            </form>
                          )
                        )}
                      </li>
                    );
                  })}
                </ul></section>;})}</div>
              ) : (
                <p>No extracted facts yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
        <aside className="case-rail" aria-label="Tasks and activity">
          <section className="next-action">
            <p className="eyebrow">Suggested next action</p>
            <h2>{next.title}</h2>
            <p>{next.detail}</p>
            <a href={next.href}>
              Continue review <ArrowRight size={15} aria-hidden="true" />
            </a>
            <p className="rail-note">
              Actions remain subject to your role and the current case version.
            </p>
          </section>
          <Card>
            <CardHeader>
              <CardTitle>Outstanding work</CardTitle>
            </CardHeader>
            <CardContent>
              {!app.analyst_id && (
                <p>
                  <ListChecks size={15} aria-hidden="true" /> Analyst assignment
                  pending
                </p>
              )}
              {!documents.length && <p>Source documents not yet collected.</p>}
              {documents
                .filter(
                  (d) =>
                    d.status !== "READY" || d.extraction_status !== "PARSED",
                )
                .map((d) => (
                  <p key={d.id}>
                    Document processing:{" "}
                    <StatusBadge
                      value={
                        d.status !== "READY" ? d.status : d.extraction_status
                      }
                    />
                  </p>
                ))}
              {findings.map((f) => (
                <p key={f.id}>
                  <a href={"/applications/" + app.id + "/credit"}>
                    {f.credit_queries?.question ?? "Credit finding"}
                  </a>{" "}
                  · {f.status}
                </p>
              ))}
              {tasks.map((t) => (
                <p key={t.id}>
                  {t.kind.replaceAll("_", " ")} · {t.status}
                </p>
              ))}
              {!tasks.length && !findings.length && documents.length > 0 && (
                <p>
                  No recorded tasks or unresolved credit findings. Review and
                  approval gates still apply.
                </p>
              )}
              <h3>Assistance requests</h3>
              {help.length ? (
                help.map((h) => {
                  const receipt = app.workflow_events.find(event => {
                    const payload = event.payload as { helpRequestId?: string };
                    return payload?.helpRequestId === h.id;
                  });
                  const brief = (receipt?.payload as { brief?: Awaited<ReturnType<typeof handoffBriefIn>> } | undefined)?.brief;
                  return <div key={h.id}>
                    <p>{h.note} · Manual task {h.task_id}</p>
                    {brief && <details>
                      <summary>Application progress when assistance was requested</summary>
                      <ApplicationReadiness readiness={{ progress: brief.progress, items: brief.gaps, next: null }}/>
                      {brief.known?.businessCategory && <p>Business category · {brief.known.businessCategory}</p>}
                      {brief.known?.fundingPurpose && <p>Funding purpose · {brief.known.fundingPurpose}</p>}
                      {brief.known?.requestedAmount && <p>Requested amount · INR {brief.known.requestedAmount}</p>}
                      {brief.next && <p>{brief.next}</p>}
                      <p>{brief.priorDiyVoice === "PERMITTED_FOR_PRIOR_ANSWER" ? "DIY recording permission applied to a previous answer." :
                        brief.priorDiyVoice === "WITHDRAWN" ? "The last DIY recording permission was withdrawn." :
                        "No DIY recording permission was on file."}</p>
                    </details>}
                  </div>;
                })
              ) : (
                <p className="text-muted-foreground">
                  No assistance requested.
                </p>
              )}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Activity history</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="activity-timeline">
                {app.workflow_events.map((event) => (
                  <li key={event.id}>
                    <span className="activity-dot" />
                    <p>{event.type}</p>
                    <time dateTime={event.occurred_at.toISOString()}>
                      {event.occurred_at.toLocaleString("en-IN", {
                        timeZone: "Asia/Kolkata",
                      })}{" "}
                      IST
                    </time>
                  </li>
                ))}
              </ol>
              {!app.workflow_events.length && <p>No activity recorded.</p>}
            </CardContent>
          </Card>
        </aside>
      </div>
    </main>
  );
}
