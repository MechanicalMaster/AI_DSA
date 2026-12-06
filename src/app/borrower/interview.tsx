"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { onboarding } from "../../domain/onboarding/service";
import { Upload } from "../applications/[id]/upload";
export function Interview({id,data}:{id:string;data:Awaited<ReturnType<typeof onboarding>>}) {
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false),[editing,setEditing]=useState(false);const router=useRouter();const q=data.question;
 async function command(path:string,body:object){setBusy(true);setMessage("");try{const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw new Error(result.error?.message??"Unable to save.");router.refresh();setEditing(false);return true;}catch(e){setMessage(e instanceof Error?e.message:"Unable to save.");return false;}finally{setBusy(false);}}
 const base="/api/applications/"+id;
 return <>
  <h2>Your information</h2><p>{data.confirmedCount} of {data.total} business fields confirmed. Borrower confirmation remains separate from analyst verification.</p>
  <ul>{Object.entries(data.confirmed).map(([key,value])=><li key={key}>{key.replaceAll("_"," ")}: {value}</li>)}</ul>
  {data.editable&&q?<section><h3>{q.question}</h3>
   {data.proposal&&!editing?<><p>Please confirm your answer: {data.proposal.value}</p><button disabled={busy} onClick={()=>command(base+"/facts/confirm",{requestId:crypto.randomUUID(),expectedVersion:data.version,field:q.field,proposalId:data.proposal!.id})}>Confirm my answer</button> <button onClick={()=>setEditing(true)}>Change my answer</button></>:
    q.candidates.length&&!editing?<><p>{q.conflict?"Current documents disagree. Choose the correct source or provide a correction.":"This value was found in your document. Please confirm it."}</p>{q.candidates.map(c=><article key={c.id}><p>{c.value} · Financials page {c.page}</p><blockquote>{c.quote}</blockquote><button disabled={busy} onClick={()=>command(base+"/facts/confirm",{requestId:crypto.randomUUID(),expectedVersion:data.version,field:q.field,sourceFactId:c.id})}>Confirm document value {c.value}</button></article>)}<button onClick={()=>setEditing(true)}>Provide a different answer</button></>:
    <form key={q.field} onSubmit={async e=>{e.preventDefault();const form=new FormData(e.currentTarget);await command(base+"/chat",{clientMessageId:crypto.randomUUID(),expectedVersion:data.version,field:q.field,value:String(form.get("value"))});}}>
     <label>{q.label}{q.options?<select name="value" required>{q.options.map(v=><option key={v}>{v}</option>)}</select>:<input name="value" required maxLength={160} inputMode={q.component==="amount"?"decimal":"text"}/>}</label> <button disabled={busy}>Review my answer</button>
    </form>}
  </section>:<p>{data.question?"Your case is with the analyst. Request assistance for changes.":"Business information received. Document processing and analyst review remain separate."}</p>}
  <h2>Documents</h2><p>You may upload documents before answering questions. Parsed business fields will be offered for confirmation.</p>
  {(["FINANCIALS","BANK","GST"] as const).map(type=>{const docs=data.documents.filter(d=>d.type===type);return <p key={type}>{type}: {docs.length?docs.map(d=>d.status+" / "+d.extraction_status).join(", "):"Required - upload a searchable PDF"}</p>;})}
  {data.documents.filter(d=>d.type==="UNKNOWN").map(d=><p key={d.id}>Uploaded PDF: {d.status} / {d.extraction_status} {d.issue}</p>)}
  {data.editable&&<Upload applicationId={id}/>}<p><button onClick={()=>router.refresh()}>Refresh document progress</button></p>
  <h2>Request assistance</h2><form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;if(await command("/api/borrower/applications/"+id+"/help",{requestId:crypto.randomUUID(),note:String(new FormData(form).get("note"))})){setMessage("Assistance requested. A manual task has been created; no appointment has been booked.");form.reset();}}}>
   <label>How can we help? <textarea name="note" required minLength={10} maxLength={2000}/></label> <button disabled={busy}>Request human assistance</button>
  </form>{message&&<p role="status">{message}</p>}
 </>;
}
