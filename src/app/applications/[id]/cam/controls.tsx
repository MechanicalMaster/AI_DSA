"use client";
import { useState } from "react";
export function Command({path,body,label,fields}:{path:string;body:Record<string,unknown>;label:string;fields?:{key:string;label:string;value?:string;checkbox?:boolean;multiline?:boolean}[]}) {
 const [message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 return <form onSubmit={async e=>{e.preventDefault();setBusy(true);const form=new FormData(e.currentTarget);try{
  const values:Record<string,unknown>={...body,requestId:crypto.randomUUID()};
  for(const f of fields??[])values[f.key]=f.checkbox?form.get(f.key)==="on":String(form.get(f.key)??"");
  if(typeof values.sections==="string")values.sections=JSON.parse(values.sections);
  const response=await fetch(path,{method:label==="Save narrative as new revision"?"PATCH":"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(values)});
  const result=await response.json();if(!response.ok)throw new Error(result.error?.message??"Action failed");window.location.reload();
 }catch(error){setMessage(error instanceof Error?error.message:"Action failed");setBusy(false);}}}>
 {(fields??[]).map(f=><p key={f.key}><label>{f.checkbox?<><input type="checkbox" name={f.key}/>{f.label}</>:<>{f.label}{f.multiline?<textarea name={f.key} defaultValue={f.value} required rows={8} style={{width:"100%"}}/>:<input name={f.key} defaultValue={f.value} required minLength={f.key==="recipient"?3:10}/>}</>}</label></p>)}
 <button disabled={busy}>{busy?"Working…":label}</button>{message&&<p role="alert">{message}</p>}
 </form>;
}
