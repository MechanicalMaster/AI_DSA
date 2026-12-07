"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "../../../../components/ui/button";
import { StatusBadge } from "../../../../components/case-workspace";
import { meetingTime } from "../../../../domain/meetings/time";
import { ScheduleFields,scheduleBody } from "./schedule-fields";
import type { Meeting } from "./types";
export function MeetingList({id,data}:{id:string;data:{version:number;editable:boolean;meetings:Meeting[]}}){
 const router=useRouter(),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 return <div className="meeting-workspace"><section className="workspace-panel"><h2>Scheduled meetings and visit history</h2>{data.meetings.length?<div className="meeting-list">{data.meetings.map(m=><article key={m.id}><div><a href={'/applications/'+id+'/meetings/'+m.id}>{m.title}</a><p>{meetingTime(m.scheduled_start)} — {meetingTime(m.scheduled_end)}</p><p>{m.location||'Location not specified'} · {m.merchant_confirmed?'Merchant confirmed':'Proposed time'}</p></div><StatusBadge value={m.status}/></article>)}</div>:<p>No meetings have been scheduled for this application.</p>}</section>
 {data.editable?<section className="workspace-panel"><h2>Schedule a meeting</h2><form onSubmit={async e=>{e.preventDefault();setBusy(true);setMessage('');try{const r=await fetch('/api/applications/'+id+'/meetings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...scheduleBody(e.currentTarget),expectedVersion:data.version,requestId:crypto.randomUUID()})});const b=await r.json();if(!r.ok)throw Error(b.error?.message??'Could not schedule meeting.');router.push('/applications/'+id+'/meetings/'+b.data.id);}catch(e){setMessage(e instanceof Error?e.message:'Could not schedule meeting.');}finally{setBusy(false);}}}><ScheduleFields/><Button disabled={busy}>{busy?'Saving…':'Schedule meeting'}</Button>{message&&<p role="status">{message}</p>}</form></section>:<p>Scheduling and meeting updates are available to the assigned analyst. Admin can inspect this history.</p>}
 </div>;
}
