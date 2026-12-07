"use client";
import { useState } from "react";
import { Button } from "../../components/ui/button";
import { definitions,categorySuggestions,type Field } from "../../domain/onboarding/definitions";
import { VoiceAnswer } from "./voice-answer";
export function AnswerEditor({id,field,version,initial="",busy,onSave,onCancel,voice=true}:{id:string;field:Field;version:number;initial?:string;busy:boolean;onSave:(value:string)=>Promise<boolean>;onCancel?:()=>void;voice?:boolean}) {
 const [value,setValue]=useState(initial);const definition=definitions[field];
 return <>
  {voice&&<VoiceAnswer key={field+"/"+version} id={id} field={field} version={version} question={definition.question} onAnswer={setValue}/>}
  <form onSubmit={async e=>{e.preventDefault();await onSave(value);}}>
   <label>{definition.label}
    {definition.options?<select name="value" value={value} required onChange={e=>setValue(e.target.value)}><option value="" disabled>Choose an option</option>{definition.options.map(v=><option key={v}>{v}</option>)}</select>:<input name="value" value={value} onChange={e=>setValue(e.target.value)} required maxLength={160} type={field==="vintage_years"?"number":"text"} min={field==="vintage_years"?0:undefined} max={field==="vintage_years"?100:undefined} step={field==="vintage_years"?1:undefined} inputMode={definition.component==="amount"?"decimal":field==="vintage_years"?"numeric":"text"} list={field==="category"?"business-categories":undefined} autoCapitalize={field==="gstin"?"characters":undefined} spellCheck={field==="gstin"?false:undefined}/>}
   </label>
   {field==="category"&&<><datalist id="business-categories">{categorySuggestions.map(v=><option key={v} value={v}/>)}</datalist><p className="field-hint">Choose a suggestion or enter your own business category. If you choose Other, describe your business instead.</p></>}
   {definition.component==="amount"&&<p className="field-hint">Enter the full amount in rupees, for example 500000.00.</p>}
   {field==="gstin"&&<p className="field-hint">Use your registration record, independently of the uploaded GST report.</p>}
   <p className="field-hint">Saving confirms this answer as your declaration. Our analyst will verify it separately.</p>
   <div className="borrower-actions"><Button disabled={busy}> {busy?"Saving…":onCancel?"Save changes":"Save and continue"}</Button>{onCancel&&<Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Cancel</Button>}</div>
  </form>
 </>;
}
