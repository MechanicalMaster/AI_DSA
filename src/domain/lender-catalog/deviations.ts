import { z } from "zod";
import { event, transaction } from "../cam/service";
import { digest, lockedCase } from "../cam/context";
import { WorkflowError } from "../../workflows/transition";
import { release02Features } from "../release02/features";
import { catalogMatchesIn } from "./matches";

const command = z.object({
  requestId:z.uuid(), publication:z.uuid(), basis:z.string().regex(/^[a-f0-9]{64}$/),
  ruleId:z.string().max(24), reason:z.string().trim().min(20).max(1500),
  disposition:z.enum(["ACCEPT_EXCEPTION_REQUEST","REJECT"]),
  evidence:z.uuid(), expectedVersion:z.number().int().positive(),
}).strict();

export async function reviewDeviation(actorId:string,id:string,raw:unknown) {
  if (!release02Features().LENDER_V2) throw new WorkflowError(404,"Lender review unavailable.");
  const input = command.parse(raw);
  return transaction(async db=>{
    await lockedCase(db,actorId,id);
    const key = `lender-deviation/${id}/${input.requestId}`;
    const prior = (await db.query("SELECT payload,actor_id FROM workflow_events WHERE idempotency_key=$1",[key])).rows[0];
    if (prior) {
      if(prior.actor_id!==actorId||prior.payload.commandHash!==digest(input)) throw new WorkflowError(409,"Request key reused.");
      return;
    }
    const matches = await catalogMatchesIn(db,actorId,id);
    const match = matches.find(entry=>entry.id===input.publication);
    if (!match || match.basis!==input.basis || match.version!==input.expectedVersion) throw new WorkflowError(409,"The lender evaluation changed. Refresh first.");
    const result = match.rules.find(entry=>entry.rule.id===input.ruleId);
    if (result?.outcome!=="DEVIATION" || result.rule.type!=="deviable" || !result.sources.some(source=>source.evidenceId===input.evidence) && !result.bureauSources?.includes(input.evidence))
      throw new WorkflowError(422,"Select an evidenced deviation from the current evaluation.");
    if (result.decision) throw new WorkflowError(409,"This deviation has already been reviewed.");
    await event(db,id,actorId,"lender.deviation_reviewed",key,{
      schemaVersion:1,publication:input.publication,basis:input.basis,ruleId:input.ruleId,
      reason:input.reason,disposition:input.disposition,evidence:input.evidence,commandHash:digest(input),
    });
  });
}
