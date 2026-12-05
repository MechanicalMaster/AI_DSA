import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../server/staff";
import { visibleCase } from "../../../domain/applications/cases";

import { database } from "../../../server/db";
import { Upload } from "./upload";

export default async function CaseDetail({ params }: { params: Promise<{ id: string }> }) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const documents = await database().documents.findMany({ where: { application_id: app.id }, orderBy: { created_at: "asc" } });
  return <main>
    <a href="/applications">Applications</a>
    <h1>{app.borrowers.display_name}</h1>
    <dl>
      <dt>Application ID</dt><dd>{app.id}</dd>
      <dt>State</dt><dd>{app.state}</dd>
      <dt>Version</dt><dd>{app.version}</dd>
      <dt>Assigned analyst</dt><dd>{app.users?.authSubject ?? "Unassigned"}</dd>
      <dt>Requested amount</dt><dd>{app.requested_amount ? "INR " + app.requested_amount.toFixed(2) : "Unknown"}</dd>
    </dl>
    <h2>Outstanding work</h2>
    <p>Document collection, assessment and approvals are pending. This manually created case starts in DRAFT.</p>
    <p><a href={"/api/applications/" + app.id + "/placeholder"}>Download placeholder PDF</a></p>
    <h2>Documents</h2>
    <p>PDF only, up to 20 MB and 100 pages. Files stay in quarantine until scanning and validation succeed.</p>
    <Upload applicationId={app.id} />
    <p><a href={"/applications/" + app.id}>Refresh document status</a></p>
    {documents.length ? <ul>{documents.map(document => <li key={document.id}>
      <p>Document {document.id} — {document.status} — version {document.version}</p>
      {document.issue && <p>{document.issue}</p>}
      {document.status === "QUARANTINED" && <p>Scanning pending. If this persists, ask the operator to check the worker and ClamAV.</p>}
      {document.status === "READY" && <a href={"/api/documents/" + document.id + "/view"}>Download scanned PDF</a>}
    </li>)}</ul> : <p>No documents uploaded.</p>}
    <h2>Timeline</h2>
    <ul>{app.workflow_events.map(event => <li key={event.id}>
      <time dateTime={event.occurred_at.toISOString()}>{event.occurred_at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} IST</time> — {event.type}
    </li>)}</ul>
  </main>;
}
