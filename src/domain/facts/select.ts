import type {Prisma} from "../../generated/prisma/client";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database } from "../../server/db";
import { WorkflowError } from "../../workflows/transition";

export async function selectFact(actorId:string, applicationId:string, factId:string, expectedVersion:number) {
  z.object({applicationId:z.uuid(),factId:z.uuid(),expectedVersion:z.number().int().positive()}).parse({applicationId,factId,expectedVersion});
  return database().$transaction(tx=>selectFactIn(tx,actorId,applicationId,factId,expectedVersion));
}
async function selectFactIn(tx:Prisma.TransactionClient,actorId:string,applicationId:string,factId:string,expectedVersion:number) {
    const actor=await tx.user.findFirst({where:{id:actorId,active:true}});
    const apps=await tx.$queryRaw<{id:string;tenant_id:string;analyst_id:string|null;version:number;state:string}[]>`
      SELECT * FROM applications WHERE id=${applicationId}::uuid FOR UPDATE`;
    const app=apps[0];
    if (!actor || !app || app.tenant_id!==actor.tenantId || app.analyst_id!==actor.id || actor.role!=="ANALYST")
      throw new WorkflowError(404,"Assigned analyst required.");
    if (!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW","CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED"].includes(app.state))
      throw new WorkflowError(422,"Current credit review required.");
    const fact=await tx.facts.findFirst({where:{id:factId,application_id:applicationId},include:{evidence:{include:{documents:true}}}});
    if (!fact || !fact.evidence?.documents || fact.origin!=="EXTRACTED") throw new WorkflowError(422,"Extracted source evidence required.");
    const value=fact.value_json as {value:string|null;confidence:number};
    if (value.value===null || value.confidence<0.9 || fact.evidence.source_hash!==fact.evidence.documents.sha256 ||
        fact.evidence.documents.extraction_status!=="PARSED") throw new WorkflowError(422,"Unknown or low-confidence fact requires further evidence.");
    const newer=await tx.documents.findFirst({where:{replaces_id:{in:[fact.evidence.documents.id,...(fact.evidence.documents.parent_id?[fact.evidence.documents.parent_id]:[])]}}});
    if(newer) throw new WorkflowError(422,"Source document has been replaced.");
    const key={application_id:applicationId,key:fact.key,entity_key:fact.entity_key,period:fact.period};
    const current=await tx.fact_selections.findUnique({where:{application_id_key_entity_key_period:key},include:{facts:true}});
    if(current?.facts.supersedes_id===fact.id) return current.fact_id;
    if(app.version!==expectedVersion) throw new WorkflowError(409,"Case changed. Refresh before selecting.");
    const id=randomUUID();
    await tx.facts.create({data:{id,...key,value_json:fact.value_json!,unit:fact.unit,origin:"REVIEWED",status:"REVIEWED",
      evidence_id:fact.evidence_id,supersedes_id:fact.id,model_run_id:fact.model_run_id}});
    await tx.fact_selections.upsert({where:{application_id_key_entity_key_period:key},create:{...key,fact_id:id,selected_by:actorId},
      update:{fact_id:id,selected_by:actorId}});
    await tx.applications.update({where:{id:applicationId},data:{version:{increment:1},current_analysis_id:null,updated_at:new Date()}});
    const eventId=randomUUID();
    await tx.workflow_events.create({data:{id:eventId,application_id:applicationId,actor_id:actorId,type:"fact.selected",
      correlation_id:randomUUID(),idempotency_key:"selected/"+id,payload:{schemaVersion:1,factId:id,sourceFactId:fact.id}}});
    await tx.jobs.create({data:{id:randomUUID(),event_id:eventId,type:"fact.selected",idempotency_key:"selected/"+id,
      payload:{schemaVersion:1,applicationId,factId:id}}});
    return id;
}

export async function selectFactGroup(actorId:string,applicationId:string,raw:unknown){
 const input=z.object({group:z.enum(['FINANCIALS','BANK','GST','OTHER']),expectedVersion:z.number().int().positive(),requestId:z.uuid()}).strict().parse(raw);z.uuid().parse(applicationId);
 return database().$transaction(async tx=>{
  const actor=await tx.user.findFirst({where:{id:actorId,active:true}});
  const app=(await tx.$queryRaw<{id:string;tenant_id:string;analyst_id:string|null;version:number;state:string}[]>`SELECT * FROM applications WHERE id=${applicationId}::uuid FOR UPDATE`)[0];
  if(!actor||!app||actor.role!=='ANALYST'||app.tenant_id!==actor.tenantId||app.analyst_id!==actor.id)throw new WorkflowError(404,'Assigned analyst required.');
  const key='bulk-facts/'+applicationId+'/'+input.requestId,prior=await tx.workflow_events.findUnique({where:{idempotency_key:key}});
  if(prior){const p=prior.payload as {group:string;expectedVersion:number;selected:number;skipped:number};if(prior.actor_id!==actorId||p.group!==input.group||p.expectedVersion!==input.expectedVersion)throw new WorkflowError(409,'Request key reused.');return {selected:p.selected,skipped:p.skipped};}
  if(!['DRAFT','ONBOARDING','COLLECTING','ASSESSING','CREDIT_REVIEW','CREDIT_APPROVED','CAM_DRAFT','CAM_APPROVED'].includes(app.state))throw new WorkflowError(422,'Current credit review required.');
  if(app.version!==input.expectedVersion)throw new WorkflowError(409,'Case changed. Refresh before selecting.');
  const docs=await tx.documents.findMany({where:{application_id:applicationId}}),currentDocs=docs.filter(d=>d.status==='READY'&&d.extraction_status==='PARSED'&&!docs.some(n=>n.replaces_id===d.id||d.parent_id!==null&&n.replaces_id===d.parent_id)&&(input.group==='OTHER'?!['FINANCIALS','BANK','GST'].includes(d.type):d.type===input.group));
  const facts=await tx.facts.findMany({where:{application_id:applicationId,origin:'EXTRACTED',evidence:{document_id:{in:currentDocs.map(d=>d.id)}}},include:{evidence:true},orderBy:{id:'asc'}});
  const slot=(f:{key:string;period:string;entity_key:string})=>JSON.stringify([f.key,f.period,f.entity_key]);
  const selections=await tx.fact_selections.findMany({where:{application_id:applicationId},include:{facts:{include:{evidence:true}}}}),taken=new Set(selections.filter(s=>{const e=s.facts.evidence;if(!e?.document_id)return true;return docs.some(d=>d.id===e.document_id&&d.status==='READY'&&d.extraction_status==='PARSED'&&d.sha256===e.source_hash&&!docs.some(n=>n.replaces_id===d.id||d.parent_id!==null&&n.replaces_id===d.parent_id));}).map(slot));
  const eligible=facts.filter(f=>{const v=f.value_json as {value:string|null;confidence:number};return v.value!==null&&Number.isFinite(v.confidence)&&v.confidence>=.9&&currentDocs.some(d=>d.id===f.evidence?.document_id&&d.sha256===f.evidence.source_hash);});
  const counts=new Map<string,number>();for(const f of eligible)counts.set(slot(f),(counts.get(slot(f))??0)+1);
  let selected=0;for(const f of eligible){if(taken.has(slot(f))||counts.get(slot(f))!==1)continue;await selectFactIn(tx,actorId,applicationId,f.id,app.version+selected);selected++;taken.add(slot(f));}
  const skipped=facts.length-selected;
  await tx.workflow_events.create({data:{id:randomUUID(),application_id:applicationId,actor_id:actorId,type:'facts.bulk_selected',correlation_id:input.requestId,idempotency_key:key,payload:{schemaVersion:1,...input,selected,skipped}}});
  return {selected,skipped};
 },{timeout:30000});
}
