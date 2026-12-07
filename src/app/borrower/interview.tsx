"use client";
import { BankMonthlySummary } from "../../components/bank-monthly-summary";
import { Button } from "../../components/ui/button";
import { FileText, Headphones, CheckCircle2, ArrowRight, Clock3, Pencil, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { onboarding } from "../../domain/onboarding/service";
import { definitions,fields,type Field } from "../../domain/onboarding/definitions";
import { documentNames,documentProgress,displayAnswer,reviewReadiness } from "../../domain/onboarding/presentation";
import { Upload } from "../applications/[id]/upload";
import { AnswerEditor } from "./answer-editor";
export function Interview({id,data}:{id:string;data:Awaited<ReturnType<typeof onboarding>>}) {
 const [message,setMessage]=useState(""),[messageScope,setMessageScope]=useState("question"),[busy,setBusy]=useState(false),[editing,setEditing]=useState(false),[editingField,setEditingField]=useState<Field|null>(null),[attested,setAttested]=useState(false);
 const router=useRouter(),q=data.question,base="/api/applications/"+id,borrowerBase="/api/borrower/applications/"+id;
 const readiness=reviewReadiness(data.confirmedCount,data.documents),waiting=!data.editable;
 const pending=data.documents.some(d=>d.status==="QUARANTINED"||(d.status==="READY"&&["PENDING","RUNNING"].includes(d.extraction_status)));
 useEffect(()=>{if(!pending)return;const timer=setInterval(()=>router.refresh(),5000);return ()=>clearInterval(timer);},[pending,router]);
 useEffect(()=>{setAttested(false);},[data.version]);
 async function command(path:string,body:object) {
  setBusy(true);setMessage("");setMessageScope(path.endsWith("/help")?"help":path.endsWith("/submit")?"review":"question");
  try {
   const response=await fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
   const result=await response.json();if(!response.ok)throw new Error(result.error?.message??"Unable to save. Please refresh and try again.");
   setEditing(false);setEditingField(null);router.refresh();return true;
  }catch(e){setMessage(e instanceof Error?e.message:"Unable to save.");return false;}finally{setBusy(false);}
 }
 const save=(field:Field,value:string)=>command(borrowerBase+"/answer",{requestId:crypto.randomUUID(),expectedVersion:data.version,field,value});
 let nextTitle="Complete your business details",nextText="Answer one question at a time. Your saved progress stays with this application.",nextLink="#business-details";
 if(waiting){nextTitle="Your application is with the review team";nextText="You can leave this page and return later. Our team will review your information and documents. Use assistance below if you need to make a change.";nextLink="#review-application";}
 else if(!q){nextTitle=readiness.ready?"Ready for your final review":"Business details complete · Check your documents";nextText=readiness.ready?"Review your answers below, then send your application to our analyst. This does not approve credit.":"Upload any missing documents. Received files must finish processing before you can send the application for analyst review.";nextLink=readiness.ready?"#review-application":"#your-documents";}
 const delay=data.documents.some(d=>documentProgress(d).tone==="delayed");
 if(!waiting&&!q&&delay){nextTitle="Information complete · Document processing delayed";nextText="Your uploads are saved. Our team is resolving a processing issue. No replacement is needed while we resolve it.";}
 return <>
  <section className={"borrower-next "+(waiting?"is-complete":"")} aria-labelledby="next-action-title">
   <span className="step-kicker">{waiting?"Application received":"Your next step"}</span><h2 id="next-action-title">{nextTitle}</h2><p>{nextText}</p>
   {!waiting&&<a href={nextLink} className="borrower-next-link">{q?"Continue your application":readiness.ready?"Review and send":"View documents"}<ArrowRight size={16} aria-hidden="true"/></a>}
   {data.receipt&&<p className="receipt"><CheckCircle2 size={16} aria-hidden="true"/> Sent for analyst review on {new Date(data.receipt.at).toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST. Reference: {data.receipt.id}</p>}
  </section>
  <nav className="borrower-steps" aria-label="Application steps">
   <a href="#business-details" aria-current={q&&!waiting?"step":undefined}><span>{data.confirmedCount===data.total?<CheckCircle2 size={18} aria-hidden="true"/>:"1"}</span><div>Business details<small>{data.confirmedCount} of {data.total} confirmed</small></div></a>
   <a href="#your-documents" aria-current={!q&&!readiness.ready&&!waiting?"step":undefined}><span>{readiness.processed===3?<CheckCircle2 size={18} aria-hidden="true"/>:"2"}</span><div>Documents<small>{readiness.processed} of 3 types processed</small></div></a>
   <a href="#review-application" aria-current={waiting||readiness.ready?"step":undefined}><span>{waiting?<Clock3 size={18} aria-hidden="true"/>:"3"}</span><div>Review & send<small>{waiting?"With review team":"Final check"}</small></div></a>
  </nav>
  <section id="business-details" className="borrower-information">
   <div className="borrower-section-heading"><div><span className="step-kicker">Step 01</span><h2>Your information</h2></div><span className="completion-chip">{data.confirmedCount}/{data.total}</span></div>
   <progress aria-label="Business fields confirmed" value={data.confirmedCount} max={data.total}/>
   <p>{data.confirmedCount} of {data.total} business fields confirmed. Borrower confirmation remains separate from analyst verification.</p>
   {data.editable&&<p className="field-hint">Prefer to speak? Use Talk through your application on a question, or edit a saved answer to use voice.</p>}
   {!!Object.keys(data.confirmed).length&&<details className="answer-summary" open={!!editingField}><summary>Review your saved answers</summary>
    <dl className="borrower-answer-grid">{fields.filter(key=>data.confirmed[key]!==undefined).map(key=><div key={key}><dt>{definitions[key as Field].label}</dt><dd>{displayAnswer(key,data.confirmed[key]!)}{data.editable&&<Button variant="ghost" size="sm" aria-label={"Edit "+definitions[key as Field].label} onClick={()=>{setEditingField(key as Field);setMessage("");}}><Pencil size={14} aria-hidden="true"/>Edit</Button>}</dd></div>)}</dl>
   </details>}
   {editingField&&data.editable?<section className="question-card"><h3>Update {definitions[editingField].label.toLowerCase()}</h3><AnswerEditor key={editingField} id={id} field={editingField} version={data.version} initial={data.confirmed[editingField]} busy={busy} onSave={value=>save(editingField,value)} onCancel={()=>setEditingField(null)}/></section>:
    data.editable&&q?<section className="question-card"><span className="step-kicker">Question {data.confirmedCount+1} of {data.total}</span><h3>{q.question}</h3>
     {data.proposal&&!editing?<><p>Please confirm your answer: {data.proposal.value}</p><div className="borrower-actions"><Button disabled={busy} onClick={()=>command(base+"/facts/confirm",{requestId:crypto.randomUUID(),expectedVersion:data.version,field:q.field,proposalId:data.proposal!.id})}>Confirm my answer</Button><Button variant="outline" onClick={()=>setEditing(true)}>Change my answer</Button></div></>:
      q.candidates.length&&!editing?<><p>{q.conflict?"Current documents disagree. Choose the correct source or provide a correction.":"This value was found in your document. Please confirm it."}</p>{q.candidates.map(c=><article key={c.id}><p>{displayAnswer(q.field,c.value)} · Financials page {c.page}</p><blockquote>{c.quote}</blockquote><Button disabled={busy} onClick={()=>command(base+"/facts/confirm",{requestId:crypto.randomUUID(),expectedVersion:data.version,field:q.field,sourceFactId:c.id})}>Confirm document value {c.value}</Button></article>)}<Button variant="outline" onClick={()=>setEditing(true)}>Provide a different answer</Button></>:
      <AnswerEditor key={q.field+"/"+data.version} id={id} field={q.field} version={data.version} initial={data.proposal?.value} busy={busy} onSave={value=>save(q.field,value)}/>}
    </section>:<p className="section-complete"><CheckCircle2 size={17} aria-hidden="true"/>{q?"Your case is with the analyst. Request assistance for changes.":"Business information received. Document processing and analyst review remain separate."}</p>}
   {message&&messageScope==="question"&&<p className="borrower-feedback" role="status">{message}</p>}
  </section>
  <section id="your-documents" className="borrower-documents">
   <div className="borrower-section-heading"><div><span className="step-kicker">Step 02</span><h2>Documents</h2></div><span className="completion-chip">{readiness.processed}/3</span></div>
   <p>Upload searchable PDFs. You may upload documents before answering questions; extracted business details will be offered for confirmation.</p>
   <div className="borrower-document-grid">{(["FINANCIALS","BANK","GST"] as const).map(type=>{
    const docs=data.documents.filter(d=>d.type===type),complete=docs.some(d=>d.status==="READY"&&d.extraction_status==="PARSED");
    return <article className={"borrower-document-type "+(complete?"is-complete":"")} key={type}><FileText size={20} aria-hidden="true"/><div><h3>{documentNames[type]}</h3><p>{complete?"Processed · analyst review next":docs.length?"Received · see progress below":"Required — upload a searchable PDF"}</p></div>{complete&&<CheckCircle2 size={18} aria-hidden="true"/>}</article>;
   })}</div>
   {data.documents.length>0&&<div className="document-progress-list" aria-label="Uploaded document progress">{data.documents.map((d,index)=>{const status=documentProgress(d);return <article key={d.id} className={"document-progress "+status.tone}><div><strong>{documentNames[d.type]??"Uploaded document"}{d.type==="UNKNOWN"?" "+(index+1):""}</strong><span className="document-state">{status.label}</span></div><p>{status.detail}</p><details><summary>Document reference</summary><p className="record-id">{d.id}</p></details></article>;})}</div>}
   {data.editable&&<Upload applicationId={id}/>}
   <Button variant="outline" onClick={()=>router.refresh()}>Refresh document progress</Button>
  </section>
  {data.bankSummaries.length>0&&<details className="borrower-bank-details"><summary>View monthly bank totals</summary><p className="field-hint">Swipe the table horizontally to view credits, debits and balances.</p><BankMonthlySummary summaries={data.bankSummaries}/></details>}
  <section id="review-application" className="borrower-review">
   <span className="step-kicker">Step 03</span><h2>{waiting?"What happens next":"Review and send"}</h2>
   {waiting?<><p>Our team will verify your documents, review the financial information and assess your application. No credit approval has been granted.</p><p>There is nothing else to submit here right now. Your progress is saved; return using the same invitation if your session expires.</p><a href="#borrower-help">Need to correct something? Request assistance below.</a></>:<>
    <p>Once your details and documents are complete, send them to our analyst for verification.</p>
    {!readiness.ready&&<p className="review-blocker">{q?"Complete your business details. ":""}{readiness.processed<3?"All three document types must finish processing. ":""}{delay?"A processing delay is being handled by our team.":"Check any document requiring attention above."}</p>}
    <label className="check-label"><input type="checkbox" checked={attested} disabled={!readiness.ready||busy} onChange={e=>setAttested(e.target.checked)}/>I have reviewed my answers and uploaded documents and confirm that the information I provided is correct.</label>
    <Button disabled={!readiness.ready||!attested||busy} onClick={()=>command(borrowerBase+"/submit",{requestId:crypto.randomUUID(),expectedVersion:data.version,confirmed:true})}>Send for analyst review<ArrowRight size={16} aria-hidden="true"/></Button>
    <p className="field-hint"><ShieldCheck size={14} aria-hidden="true"/> Sending requests analyst review. It does not approve a loan.</p>
   </>}
   {message&&messageScope==="review"&&<p className="borrower-feedback" role="status">{message}</p>}
  </section>
  <section id="borrower-help" className="borrower-assistance"><h2><Headphones size={18} aria-hidden="true"/>Need help?</h2><p>Ask about a document, a processing delay or a change to your saved details.</p>
   {data.help&&<p className="assistance-receipt">{data.help.status==="OPEN"?"Your assistance request is open with our team.":"A previous assistance request is recorded."}</p>}
   <form onSubmit={async e=>{e.preventDefault();const form=e.currentTarget;if(await command(borrowerBase+"/help",{requestId:crypto.randomUUID(),note:String(new FormData(form).get("note"))})){setMessage("Assistance requested. A manual task has been created; no appointment has been booked.");form.reset();}}}>
    <label>How can we help?<textarea name="note" required minLength={10} maxLength={2000} rows={3}/></label><Button disabled={busy}>Request human assistance</Button>
   </form>
   {message&&messageScope==="help"&&<p className="borrower-feedback" role="status">{message}</p>}
  </section>
 </>;
}
