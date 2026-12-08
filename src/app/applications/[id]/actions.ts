"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { staffFromTicket } from "../../../server/staff";
import { selectFact } from "../../../domain/facts/select";
import { database } from "../../../server/db";
import { visibleCase } from "../../../domain/applications/cases";
import { z } from "zod";
import { confirmProfileGstin } from "../../../domain/applications/gst-identity";

export async function chooseFact(form:FormData) {
  const appId=z.uuid().parse(form.get("applicationId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  try { await selectFact(staff.id,appId,String(form.get("factId")),Number(form.get("expectedVersion"))); }
  catch { redirect("/applications/"+appId+"?review=failed"); }
  revalidatePath("/applications/"+appId);
  redirect("/applications/"+appId);
}

export async function assignAnalyst(form:FormData) {
  const appId=z.uuid().parse(form.get("applicationId"));
  const analystId=z.uuid().parse(form.get("analystId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  if(staff.role!=="ADMIN" || !await visibleCase(staff.id,appId)) redirect("/");
  await database().$transaction(async tx=>{
    const analyst=await tx.user.findFirst({where:{id:analystId,tenantId:staff.tenantId,active:true,role:"ANALYST"}});
    if(!analyst) throw new Error("Analyst unavailable");
    const changed=await tx.applications.updateMany({where:{id:appId,tenant_id:staff.tenantId,version:Number(form.get("expectedVersion"))},
      data:{analyst_id:analyst.id,version:{increment:1},updated_at:new Date()}});
    if(changed.count!==1) throw new Error("Case changed");
    await tx.workflow_events.create({data:{id:crypto.randomUUID(),application_id:appId,actor_id:staff.id,
      type:"analyst.assigned",correlation_id:crypto.randomUUID(),idempotency_key:crypto.randomUUID(),
      payload:{schemaVersion:1,analystId}}});
  });
  revalidatePath("/applications/"+appId);
}

export async function retryExtraction(form:FormData) {
  const docId=z.uuid().parse(form.get("documentId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  const doc=await database().documents.findUnique({where:{id:docId}});
  if(!doc || !await visibleCase(staff.id,doc.application_id)) redirect("/");
  await database().$transaction(async tx=>{
    const job=await tx.jobs.findUnique({where:{idempotency_key:"ready/"+docId}});
    if(doc.status!=="READY" || doc.extraction_status==="PARSED" || !job || job.status!=="MANUAL_REVIEW") return;
    await tx.jobs.updateMany({where:{id:job.id,status:"MANUAL_REVIEW"},data:{status:"PENDING",attempt:0,run_after:new Date(),last_error:null}});
    await tx.documents.update({where:{id:docId},data:{extraction_status:"PENDING",issue:null}});
  });
  revalidatePath("/applications/"+doc.application_id);
}

export async function confirmGstin(form:FormData) {
  const appId=z.uuid().parse(form.get("applicationId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  try {
    if(form.get("independentConfirmation")!=="on") throw new Error("Independent confirmation required");
    await confirmProfileGstin(staff.id,appId,{gstin:String(form.get("gstin")),source:String(form.get("source")),
      expectedVersion:Number(form.get("expectedVersion")),requestId:String(form.get("requestId"))});
  } catch { redirect("/applications/"+appId+"?review=identity-failed#borrower-identity"); }
  revalidatePath("/applications/"+appId);
  redirect("/applications/"+appId+"#borrower-identity");
}

export async function retryDocumentInspection(form:FormData) {
 const appId=z.uuid().parse(form.get("applicationId"));
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);if(!staff)redirect("/");
 const { retryInspection }=await import("../../../domain/documents/retry-inspection");
 try{await retryInspection(staff.id,appId,{documentId:String(form.get("documentId")),expectedVersion:Number(form.get("expectedVersion")),requestId:String(form.get("requestId"))});}
 catch{redirect("/applications/"+appId+"?review=failed#documents");}
 revalidatePath("/applications/"+appId);redirect("/applications/"+appId+"#documents");
}

export async function chooseFactGroup(form:FormData){
 const appId=z.uuid().parse(form.get('applicationId')),staff=await staffFromTicket((await cookies()).get('staff')?.value);if(!staff)redirect('/');
 let result;try{const {selectFactGroup}=await import('../../../domain/facts/select');result=await selectFactGroup(staff.id,appId,{group:String(form.get('group')),expectedVersion:Number(form.get('expectedVersion')),requestId:String(form.get('requestId'))});}catch{redirect('/applications/'+appId+'?review=bulk-failed#source-facts');}
 revalidatePath('/applications/'+appId);revalidatePath('/applications/'+appId+'/financials');redirect('/applications/'+appId+'?review=bulk-selected&selected='+result.selected+'&skipped='+result.skipped+'#source-facts');
}
