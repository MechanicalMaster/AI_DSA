import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database } from "../../server/db";
import { WorkflowError } from "../../workflows/transition";

export async function selectFact(actorId:string, applicationId:string, factId:string, expectedVersion:number) {
  z.object({applicationId:z.uuid(),factId:z.uuid(),expectedVersion:z.number().int().positive()}).parse({applicationId,factId,expectedVersion});
  return database().$transaction(async tx => {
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
    const newer=await tx.documents.findFirst({where:{replaces_id:fact.evidence.documents.id}});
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
  });
}
