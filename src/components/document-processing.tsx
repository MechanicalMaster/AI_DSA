"use client";
import { useCallback,useEffect,useState,useRef } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "../app/applications/[id]/upload";
import { Button } from "./ui/button";
import { StatusBadge } from "./case-workspace";
type Doc={id:string;type:string;status:string;extraction_status:string;version:number;issue:string|null;job_status?:string;run_at?:string;duration_ms?:number;issue_code?:string;issue_message?:string;reviewed?:boolean;run_status?:string;parent_id?:string|null;first_page?:number|null;last_page?:number|null};
export function DocumentProcessing({applicationId,version,initial,canReplace=false}:{applicationId:string;version:number;initial:Doc[];canReplace?:boolean}) {
 const router=useRouter(),previous=useRef(initial);
 const [data,setData]=useState({version,documents:initial}),[message,setMessage]=useState(""),[busy,setBusy]=useState<string|null>(null);
 const refresh=useCallback(async()=>{try{const r=await fetch("/api/applications/"+applicationId+"/processing",{cache:"no-store"});const b=await r.json();if(!r.ok)throw Error(b.error?.message??"Unable to read document progress.");const finished=b.data.documents.some((next:Doc)=>{const before=previous.current.find(d=>d.id===next.id);return next.extraction_status==='PARSED'&&before?.extraction_status!=='PARSED'||before?.extraction_status==='PENDING'&&next.extraction_status==='MANUAL_REVIEW'||before?.status==='QUARANTINED'&&next.status==='MANUAL_REVIEW';});previous.current=b.data.documents;setData(b.data);if(finished)router.refresh();}catch(e){setMessage(e instanceof Error?e.message:"Unable to refresh.");}},[applicationId,router]);
 useEffect(()=>{void refresh();},[refresh,version]);
 const pending=data.documents.some(d=>d.status==="QUARANTINED"||["PENDING","RUNNING"].includes(d.job_status??""));
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>void refresh(),3000);return()=>clearInterval(timer);},[pending,refresh]);
 async function retry(id:string){setBusy(id);setMessage("");try{const r=await fetch("/api/applications/"+applicationId+"/processing",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({documentId:id,expectedVersion:data.version,requestId:crypto.randomUUID()})});const b=await r.json();if(!r.ok)throw Error(b.error?.message??"Could not queue extraction.");setMessage("Extraction queued. Progress refreshes automatically. Identity and source checks still apply.");await refresh();}catch(e){setMessage(e instanceof Error?e.message:"Retry failed.");}finally{setBusy(null);}}
 return <div className="document-processing"><Button variant="outline" onClick={()=>void refresh()}>Refresh document status</Button>{message&&<p role="status">{message}</p>}
  {!data.documents.length&&<p>No documents uploaded.</p>}
  {data.documents.map(d=><article key={d.id} className="processing-card"><h3>{d.type==="UNKNOWN"?"Source PDF":d.type==="COMPOSITE"?"Combined source PDF":d.type.replaceAll("_"," ")}</h3><p className="record-id">Document {d.id} — <StatusBadge value={d.status}/> — version {d.version}</p>
   {d.parent_id&&<p>Original pages {d.first_page}–{d.last_page}</p>}
   <p>Extraction <StatusBadge value={d.job_status==="RUNNING"?"RUNNING":d.extraction_status} label={d.job_status==="RUNNING"?"Processing":d.job_status==="PENDING"?"Queued":d.extraction_status.replaceAll("_"," ")}/></p>
   {d.status==="READY"&&d.extraction_status==="PARSED"&&d.type!=="COMPOSITE"&&<p>{d.reviewed?"Analyst review recorded":"Extracted facts are ready for analyst review."}</p>}
   {d.issue&&<p className="processing-issue">{d.issue_code&&<strong>{d.issue_code}: </strong>}{d.issue_message??d.issue}</p>}
   {d.run_at&&<p className="field-hint">Last model attempt: {new Date(d.run_at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST · {d.run_status}{d.duration_ms?" · "+(d.duration_ms/1000).toFixed(1)+"s":""}{!d.issue_code&&d.run_status!=="SUCCEEDED"?" · Detailed reason was not retained by the older worker.":""}</p>}
   {d.status==="READY"&&<a href={"/api/documents/"+d.id+"/view"}>{d.parent_id?"Download original PDF":"Download scanned PDF"}</a>}
   {d.status==="READY"&&d.extraction_status==="MANUAL_REVIEW"&&<p><Button disabled={busy===d.id} onClick={()=>void retry(d.id)}>{busy===d.id?"Queuing…":"Retry extraction"}</Button></p>}
   {canReplace&&!d.parent_id&&<details><summary>Replace this document</summary><p>Choose the corrected PDF for this business. The original stays in history; the replacement must pass scanning and extraction again.</p><Upload applicationId={applicationId} replacesId={d.id} label={"Replacement PDF for "+d.id}/></details>}
  </article>)}
 </div>;
}
