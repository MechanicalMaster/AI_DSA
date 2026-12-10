"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { analystBrief } from "../domain/copilot/service";
import { Button } from "./ui/button";
type Data = Awaited<ReturnType<typeof analystBrief>>;
type Claim = Data["brief"]["claims"][number];

export function AnalystCopilot({ id, data }: { id:string; data:Data }) {
  const router=useRouter();
  const [answer,setAnswer]=useState<Claim[]>([]);
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  async function run(command:object, asking=false) {
    setBusy(true);
    setMessage("");
    if (asking) setAnswer([]);
    try {
      const response=await fetch(`/api/applications/${id}/copilot`,{method:"POST",
        headers:{"Content-Type":"application/json"},body:JSON.stringify(command)});
      const result=await response.json();
      if (!response.ok) throw new Error(result.error?.message??"Action unavailable.");
      if (asking) {
        setAnswer(result.data.claims);
        setMessage(result.data.message);
      } else {
        setMessage("Draft workflow updated.");
        router.refresh();
      }
    } catch(error) { setMessage(error instanceof Error?error.message:"Action unavailable."); }
    finally { setBusy(false); }
  }
  const mutation = (command:object) => run({ ...command, requestId:crypto.randomUUID(), expectedVersion:data.version });
  function ask(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run({action:"ASK",prompt:new FormData(event.currentTarget).get("prompt")},true);
  }
  function claimList(claims:Claim[], allowDrafts=false) {
    return <ul>{claims.map((claim,index)=><li key={claim.source+index}>
      <p>{claim.authority} · {claim.text} <a href={claim.href}>Source evidence</a></p>
      {allowDrafts && <div className="voice-actions">
        <Button type="button" variant="outline" disabled={busy} onClick={()=>void mutation({action:"DRAFT",draftType:"QUERY",evidenceId:claim.source})}>Draft query</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={()=>void mutation({action:"DRAFT",draftType:"CORRECTION",evidenceId:claim.source})}>Draft correction</Button>
      </div>}
    </li>)}</ul>;
  }
  return <>
    <section className="workspace-panel">
      <h1>Analyst copilot</h1>
      <form onSubmit={ask}>
        <label>Ask about this case<input name="prompt" maxLength={400} required placeholder="What evidence supports the reported turnover?"/></label>
        <Button disabled={busy}>Ask</Button>
      </form>
      <p role="status">{message}</p>
      {!!answer.length && claimList(answer,true)}
    </section>
    <section className="workspace-panel">
      <h2>Application brief</h2>
      <h3>Open requirements</h3>
      {!!data.brief.gaps.length ? <ul>{data.brief.gaps.map(item=><li key={item.id}>{item.label} · {item.status.replaceAll("_"," ")}</li>)}</ul>
        : <p>No open requirements in the ledger.</p>}
      {(["Observation","Reviewed","Declared"] as const).map(authority=><details key={authority} open={authority==="Observation"}>
        <summary>{authority==="Observation"?"Bureau observations":authority==="Reviewed"?"Reviewed source facts":"Borrower declarations"}</summary>
        {data.brief.claims.some(claim=>claim.authority===authority)
          ? claimList(data.brief.claims.filter(claim=>claim.authority===authority),authority==="Observation")
          : <p>No current evidence in this group.</p>}
      </details>)}
    </section>
    <section className="workspace-panel">
      <h2>Draft actions</h2>
      {!data.drafts.length && <p>No drafts to review.</p>}
      {data.drafts.map(draft=><article className="journey-file" key={draft.id}>
        <h3>{draft.draftType==="QUERY"?"Clarification draft":"Correction draft"}</h3>
        <p>{draft.text} · {draft.outcome??"Review pending"}</p>
        {draft.outcome!=="APPROVE" && draft.outcome!=="DISMISS" && <form onSubmit={event=>{
          event.preventDefault();
          const outcome=(event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
          void mutation({action:"DISPOSITION",draftId:draft.id,outcome,reason:new FormData(event.currentTarget).get("reason")});
        }}>
          <label>Disposition reason<textarea name="reason" minLength={10} maxLength={1200} required/></label>
          <div className="voice-actions">
            <Button name="outcome" value="APPROVE" disabled={busy}>Approve internal task</Button>
            <Button name="outcome" value="HOLD" variant="outline" disabled={busy}>Hold</Button>
            <Button name="outcome" value="CLARIFY" variant="outline" disabled={busy}>Request internal clarification</Button>
            <Button name="outcome" value="DISMISS" variant="outline" disabled={busy}>Dismiss</Button>
          </div>
        </form>}
      </article>)}
    </section>
  </>;
}
