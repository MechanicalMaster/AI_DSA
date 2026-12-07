import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket } from "../../server/staff";
import { analystQueue } from "../../domain/analyst/queue";
import { PageHeader } from "../../components/page-header";
import { StatusBadge } from "../../components/case-workspace";
export default async function Page(){
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);if(!staff)redirect("/");const {cases,tasks}=await analystQueue(staff.id);
 return <main className="analyst-workspace"><PageHeader title="Analyst work queue" description={staff.role==="ADMIN"?"Review team workload across this workspace.":"Your assigned cases, processing blockers and review tasks."}/>
  <div className="portfolio-summary"><div><span>Assigned cases</span><strong>{cases.length}</strong></div><div><span>Blocked documents</span><strong>{cases.reduce((n,c)=>n+c.blocked,0)}</strong></div><div><span>Ready for review</span><strong>{cases.reduce((n,c)=>n+c.review_ready,0)}</strong></div></div>
  <section className="workspace-panel"><h2>Your next actions</h2><p>Resolve document blockers first, select and verify extracted evidence, confirm financial assumptions, resolve material queries, then review policy and CAM approvals.</p></section>
  <section className="workspace-panel"><h2>Applications requiring attention</h2>{cases.length?<div className="record-table"><table><thead><tr><th>Business</th><th>Status</th><th>Work remaining</th><th>Next action</th></tr></thead><tbody>{cases.map(c=><tr key={c.id}><td><a href={"/applications/"+c.id}>{c.display_name}</a></td><td><StatusBadge value={c.state}/></td><td>{c.blocked} blocked · {c.processing} processing · {c.review_ready} ready · {c.findings} findings</td><td><a href={"/applications/"+c.id+(c.blocked||c.processing?"#documents":c.review_ready?"/credit":"/financials")}>{c.blocked?"Resolve extraction blockers":c.processing?"Track document processing":c.review_ready?"Review documents":"Open financial workbench"}</a></td></tr>)}</tbody></table></div>:<p>No assigned applications yet. An admin must assign a case before you can review it.</p>}</section>
  <section className="workspace-panel"><h2>Open assistance and manual tasks</h2>{tasks.length?<ul>{tasks.map(t=><li key={t.id}><a href={"/applications/"+t.application_id}>{t.display_name}</a> · {t.kind.replaceAll("_"," ")}</li>)}</ul>:<p>No open manual tasks on your assigned cases.</p>}</section>
 </main>;
}
