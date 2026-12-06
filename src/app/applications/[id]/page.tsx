import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../server/staff";
import { visibleCase } from "../../../domain/applications/cases";

import { database } from "../../../server/db";
import { chooseFact, assignAnalyst, retryExtraction } from "./actions";
import { Upload } from "./upload";

export default async function CaseDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ review?: string }> }) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const documents = await database().documents.findMany({ where: { application_id: app.id }, orderBy: { created_at: "asc" } });
  const facts=await database().facts.findMany({where:{application_id:app.id,origin:"EXTRACTED"},include:{evidence:true,model_runs:true},orderBy:{created_at:"asc"}});
  const declarations=await database().facts.findMany({where:{application_id:app.id,origin:"DECLARED"},include:{evidence:true},orderBy:{created_at:"asc"}});
  const help=await database().borrower_help_requests.findMany({where:{application_id:app.id},orderBy:{created_at:"desc"}});
  const selections=await database().fact_selections.findMany({where:{application_id:app.id},include:{facts:true}});
  const analysts=staff.role==="ADMIN" ? await database().user.findMany({where:{tenantId:staff.tenantId,active:true,role:"ANALYST"}}) : [];
  return <main>
    <a href="/applications" aria-label="Back to applications">Applications</a>
    <h1>{app.borrowers.display_name}</h1>
    <dl>
      <dt>Application ID</dt><dd>{app.id}</dd>
      <dt>State</dt><dd>{app.state}</dd>
      <dt>Version</dt><dd>{app.version}</dd>
      <dt>Assigned analyst</dt><dd>{app.users?.authSubject ?? "Unassigned"}</dd>
      <dt>Requested amount</dt><dd>{app.requested_amount ? "INR " + app.requested_amount.toFixed(2) : "Unknown"}</dd>
    </dl>
    {staff.role==="ADMIN" && <form action={assignAnalyst}>
      <input type="hidden" name="applicationId" value={app.id}/><input type="hidden" name="expectedVersion" value={app.version}/>
      <label>Analyst <select name="analystId">{analysts.map(a=><option key={a.id} value={a.id}>{a.authSubject}</option>)}</select></label>
      <button>Assign analyst</button>
    </form>}
    {(await searchParams).review==="failed" && <p role="alert">Fact selection failed. Refresh the case and check source evidence, confidence and analyst assignment.</p>}
    <p><a href={"/applications/"+app.id+"/financials"}>Financial workbench</a></p>
    <p><a href={"/applications/"+app.id+"/credit"}>Credit review</a></p>
    <p><a href={"/applications/"+app.id+"/policy"}>Lender policy match</a> · <a href={"/applications/"+app.id+"/cam"}>CAM review and submission</a> · <a href={"/applications/"+app.id+"/invitation"}>Borrower invitation</a></p>
    <h2>Outstanding work</h2>
    <p>Document collection, assessment and approvals are pending. This manually created case starts in DRAFT.</p>
    <p><a href={"/api/applications/" + app.id + "/placeholder"}>Download placeholder PDF</a></p>
    <h2>Documents</h2>
    <p>PDF only, up to 20 MB and 100 pages. Files stay in quarantine until scanning and validation succeed.</p>
    <Upload applicationId={app.id} />
    <p><a href={"/applications/" + app.id}>Refresh document status</a></p>
    {documents.length ? <ul>{documents.map(document => <li key={document.id}>
      <p>Document {document.id} — {document.status} — version {document.version}</p>
      <p>Extraction {document.extraction_status}</p>
      {document.extraction_status==="MANUAL_REVIEW" && document.status==="READY" && <form action={retryExtraction}>
        <input type="hidden" name="documentId" value={document.id}/><button>Retry extraction</button>
      </form>}
      {document.issue && <p>{document.issue}</p>}
      {document.status === "QUARANTINED" && <p>Scanning pending. If this persists, ask the operator to check the worker and ClamAV.</p>}
      {document.status === "READY" && <a href={"/api/documents/" + document.id + "/view"}>Download scanned PDF</a>}
    </li>)}</ul> : <p>No documents uploaded.</p>}
    <h2>Borrower declarations</h2><p>Confirmed by the borrower; analyst verification remains required.</p>
    {declarations.map(f=><p key={f.id}>{f.key} · {(f.value_json as {value:string}).value} {f.unit} · {f.status}</p>)}
    <h2>Assistance requests</h2>{help.map(h=><p key={h.id}>{h.note} · Manual task {h.task_id}</p>)}
    <h2>Extracted facts</h2>
    <p>Extraction mode {process.env.MODE==="live"?"live model":"recorded replay"}. Select facts after reviewing their source.</p>
    {facts.length ? <ul>{facts.map(fact=>{
      const value=fact.value_json as {value:string|null;confidence:number};
      const locator=fact.evidence?.locator as {page?:number}|undefined;
      const selected=selections.some(s=>s.facts.supersedes_id===fact.id);
      return <li key={fact.id}>
        <p>{fact.key} · {fact.period} · {value.value??"Unknown"} {fact.unit} · {Math.round(value.confidence*100)}% confidence · {fact.model_runs?.mode}</p>
        {fact.evidence && <><blockquote>{fact.evidence.quote}</blockquote>
          <a href={"/documents/"+fact.evidence.document_id+"/pages/"+locator?.page}>Source page {locator?.page}</a></>}
        {selected ? <p>Selected by analyst</p> : staff.role==="ANALYST" && <form action={chooseFact}>
          <input type="hidden" name="applicationId" value={app.id}/><input type="hidden" name="factId" value={fact.id}/>
          <input type="hidden" name="expectedVersion" value={app.version}/><button disabled={value.value===null||value.confidence<0.9}>Select fact</button>
        </form>}
      </li>;
    })}</ul> : <p>No extracted facts yet.</p>}
    <h2>Timeline</h2>
    <ul>{app.workflow_events.map(event => <li key={event.id}>
      <time dateTime={event.occurred_at.toISOString()}>{event.occurred_at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</time> — {event.type}
    </li>)}</ul>
  </main>;
}
