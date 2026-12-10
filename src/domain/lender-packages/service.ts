import { bureauPolicyIn, type BureauPolicySnapshot } from "../bureau/policy";
import type pg from "pg";
import { createHash, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import { allowedRecipient, emailPrerequisites } from "../../adapters/email";
import { camAdapter, type CamAdapter } from "../../adapters/cam-narrative";
import { objectPath, storePdf } from "../../adapters/private-storage";
import { WorkflowError } from "../../workflows/transition";
import { staffCase } from "../analyst/access";
import { caseCamEvidence, digest, lockedCase } from "../cam/context";
import { renderCam, type RenderableCam } from "../cam/render";
import { validateNarrative } from "../cam/schema";
import { event, transaction } from "../cam/service";
import { creditReadinessIn } from "../credit/gates";
import { financialInput } from "../financials/snapshots";
import { catalogMatchesIn } from "../lender-catalog/matches";
import { release02Features } from "../release02/features";

const sha = z.string().regex(/^[a-f0-9]{64}$/);
const mode = () => process.env.MODE==="live" ? "live" : "replay";
const hashPdf = (bytes:Buffer) => createHash("sha256").update(bytes).digest("hex");
const base = { requestId:z.uuid(), packageId:z.uuid(), sha256:sha, confirmed:z.literal(true) };
const command = z.discriminatedUnion("action",[
  z.object({...base,action:z.literal("CONSENT"),granted:z.boolean(),note:z.string().trim().min(15).max(1000)}).strict(),
  z.object({...base,action:z.literal("APPROVE_CAM")}).strict(),
  z.object({...base,action:z.literal("SEND")}).strict(),
]);

function enabled() {
  if (!release02Features().LENDER_V2) throw new WorkflowError(404,"Lender packages unavailable.");
}

function configuredRecipient(lender:string) {
  const setting = lender==="Fictional Bank A" ? "LENDER_BANK_A_TEST_RECIPIENT"
    : lender==="Fictional NBFC B" ? "LENDER_NBFC_B_TEST_RECIPIENT" : null;
  try {
    if (!setting) throw Error();
    return allowedRecipient(process.env[setting]??"");
  } catch { throw new WorkflowError(422,"Configure an exact test recipient for this lender."); }
}

async function readPackage(db:pg.Client,id:string,packageId:string) {
  const row=(await db.query(`SELECT p.*,c.lender_name FROM lender_packages p
    JOIN lender_catalog_products c ON c.id=p.product_id WHERE p.id=$1 AND p.application_id=$2 FOR UPDATE OF p`,
  [packageId,id])).rows[0];
  if (!row) throw new WorkflowError(404,"Lender package unavailable.");
  return row;
}

async function currentOffer(db:pg.Client,actorId:string,id:string,publication:string,basis:string) {
  enabled();
  const app = await lockedCase(db,actorId,id);
  await db.query(`SELECT p.id FROM lender_catalog_products p JOIN lender_catalog_versions v ON v.product_id=p.id
    WHERE v.id=$1 AND p.tenant_id=$2 FOR SHARE OF p`,[publication,app.tenant_id]);
  const match = (await catalogMatchesIn(db,actorId,id)).find(item=>item.id===publication);
  if (!match || match.basis!==basis) throw new WorkflowError(409,"The lender review snapshot changed.");
  if (!match.analysisId || match.status!=="Rules satisfied for review")
    throw new WorkflowError(422,"Complete the lender rules, evidence and credit review before approval.");
  const blockers = await creditReadinessIn(db,actorId,id,match.analysisId,app.version,match.lender==="Fictional Bank A"?"catalog-bank-a":"catalog");
  if (blockers.length) throw new WorkflowError(422,blockers.join(" "));
  return {app,match};
}

export async function approveLenderCredit(actorId:string,id:string,raw:unknown) {
  const input=z.object({requestId:z.uuid(),publication:z.uuid(),basis:sha,
    repaymentReview:z.string().trim().min(20).max(1500),confirmed:z.literal(true)}).strict().parse(raw);
  return transaction(async db=>{
    const {app,match} = await currentOffer(db,actorId,id,input.publication,input.basis);
    const recipient = configuredRecipient(match.lender);
    if (match.lender==="Fictional Bank A" && (await db.query(`SELECT 1 FROM submissions
      WHERE application_id=$1 AND status NOT IN ('FAILED','CANCELLED') LIMIT 1`,[id])).rowCount)
      throw new WorkflowError(409,"Bank A has an existing legacy submission.");
    const existing = (await db.query("SELECT id FROM lender_packages WHERE application_id=$1 AND product_id=$2 AND basis=$3",
      [id,match.productId,match.basis])).rows[0];
    if(existing) return {id:existing.id as string};
    const packageId=randomUUID();
    await db.query(`INSERT INTO lender_packages(id,application_id,tenant_id,product_id,publication_id,analysis_id,actor_id,basis,recipient,repayment_review,mode)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [packageId,id,app.tenant_id,match.productId,match.id,match.analysisId,actorId,match.basis,recipient,input.repaymentReview,mode()]);
    await event(db,id,actorId,"lender.credit_approved",`lender-credit/${id}/${input.requestId}`,{schemaVersion:1,packageId,basis:match.basis,publication:match.id,analysisId:match.analysisId,rules:match.rules,documents:match.documents,
      ...(match.bureau?.reports.length ? { bureauBinding: match.bureau.reports.map(row=>({ id:row.id,consentId:row.consentId })),
        bureauValidUntil: match.bureau.reports.map(row=>row.validUntil).sort()[0] } : {})});
    return {id:packageId};
  });
}

async function verifyPackage(db:pg.Client,actorId:string,id:string,packageId:string) {
  await lockedCase(db,actorId,id);
  const packageRow=await readPackage(db,id,packageId);
  const {app,match}=await currentOffer(db,actorId,id,packageRow.publication_id,packageRow.basis);
  if(match.analysisId!==packageRow.analysis_id||packageRow.mode!==mode()||configuredRecipient(match.lender)!==packageRow.recipient)
    throw new WorkflowError(409,"Package analysis, mode or test recipient changed.");
  return {app,match,packageRow};
}

export async function generateLenderCam(actorId:string,id:string,packageId:string, adapter:CamAdapter=camAdapter) {
  const prepared=await transaction(async db=>{
    const {app,match,packageRow}=await verifyPackage(db,actorId,id,packageId);
    if(packageRow.status!=="CREDIT_APPROVED") throw new WorkflowError(409,"This package already has a CAM.");
    const {input}=await financialInput(db,id);
    if(packageRow.mode==="live"&&input.facts.some(f=>f.sourceMode!=="live")) throw new WorkflowError(422,"Live CAM requires live evidence.");
    const analysis=(await db.query("SELECT * FROM analyses WHERE id=$1 AND application_id=$2",[match.analysisId,id])).rows[0];
    const context:RenderableCam={schemaVersion:1,applicationId:id,borrower:app.display_name,
      analysisId:analysis.id,evaluationId:match.id,bindingHash:match.basis,input,metrics:analysis.metrics_json,forecast:analysis.forecast_json,
      ...await caseCamEvidence(db,id,analysis.id),
      ...(match.bureau?.reports.length ? { bureau: match.bureau } : {}),
      policy:{lender:match.lender,version:match.revision,terms:{annual_rate_pct:match.terms.annualRate,tenor_days:match.terms.tenorDays,
        processing_fee_pct:match.terms.processingFee,fixed_fee_inr:match.terms.fixedFee,
        collateral:match.terms.collateral,repayment:match.terms.repayment},
        result:{results:match.rules.map(({rule,observed,outcome})=>({...rule,threshold:rule.values,observed,result:outcome}))}},
    };
    return {context,revision:match.revision};
  });
  const {context,revision}=prepared;
  let narrative;
  let providerId:string|null=null;
  try {
    for(const retry of [false,true]){
      try {
        const response=await adapter({hash:digest(context),context,retry});
        narrative=validateNarrative(response.raw,context.evidence);
        providerId=response.providerId;
        break;
      } catch(error) { if(retry) throw error; }
    }
    if(!narrative) throw Error();
  } catch { throw new WorkflowError(422,"The CAM narrative could not be validated. Review the provider or replay recording."); }
  const pdf=await renderCam(context,narrative,revision,{actorId,creditApprovalId:packageId});
  const sha256=hashPdf(pdf),key=`${id}/${sha256}.pdf`;
  await storePdf(key,pdf);
  await transaction(async db=>{
    const {packageRow}=await verifyPackage(db,actorId,id,packageId);
    if(packageRow.status!=="CREDIT_APPROVED") throw new WorkflowError(409,"This package already has a CAM.");
    await db.query("UPDATE lender_packages SET status='CAM_DRAFT',sha256=$2,object_key=$3,updated_at=now() WHERE id=$1",[packageId,sha256,key]);
    await event(db,id,actorId,"lender.cam_generated","lender-cam/"+packageId,{schemaVersion:1,packageId,sha256,providerId,mode:packageRow.mode});
  });
}

function manifest(row:{id:string;recipient:string;publication_id:string;basis:string;sha256:string}) {
  return digest({packageId:row.id,recipient:row.recipient,publication:row.publication_id,basis:row.basis,sha256:row.sha256});
}

function requireBureauDisclosure(snapshot: BureauPolicySnapshot | null) {
  if (snapshot?.reports.some(row => !row.shareAllowed)) {
    throw new WorkflowError(422,"Record purpose-specific permission for every bureau summary in the lender CAM.");
  }
}

export async function dispatchPrerequisites(db:pg.Client,actorId:string,id:string,packageId:string) {
  const {packageRow:row,match}=await verifyPackage(db,actorId,id,packageId);
  requireBureauDisclosure(match.bureau);
  if(!["CAM_APPROVED","QUEUED"].includes(row.status)) throw new WorkflowError(409,"Current CAM approval required.");
  if(row.lender_name==="Fictional Bank A"&&(await db.query(`SELECT 1 FROM submissions
    WHERE application_id=$1 AND status NOT IN ('FAILED','CANCELLED') LIMIT 1`,[id])).rowCount)
    throw new WorkflowError(409,"Bank A has an existing legacy submission.");
  const events=(await db.query("SELECT id,type,payload FROM workflow_events WHERE application_id=$1 AND id IN ($2,$3)",
    [id,row.consent_event_id,row.cam_approval_id])).rows;
  const consent=events.find(item=>item.type==="lender.share_consent");
  const approval=events.find(item=>item.type==="lender.cam_approved");
  if(!consent?.payload.granted || consent.payload.manifest!==manifest(row) || approval?.payload.manifest!==manifest(row)
     || approval.payload.consentId!==consent.id) throw new WorkflowError(409,"Exact CAM approval and sharing consent required.");
  emailPrerequisites();
  const pdf=await readFile(objectPath(row.object_key));
  if(hashPdf(pdf)!==row.sha256) throw new WorkflowError(409,"CAM integrity check failed.");
  return { row,pdf };
}

export async function changeLenderPackage(actorId:string,id:string,raw:unknown) {
  const input=command.parse(raw);
  return transaction(async db=>{
    const {packageRow:row,match}=await verifyPackage(db,actorId,id,input.packageId);
    const requestKey=`lender-package/${row.id}/${input.requestId}`;
    const prior=(await db.query("SELECT payload,actor_id FROM workflow_events WHERE idempotency_key=$1",[requestKey])).rows[0];
    if(prior) {
      if(prior.actor_id!==actorId||prior.payload.commandHash!==digest(input)) throw new WorkflowError(409,"Request key reused.");
      return;
    }
    if(row.sha256!==input.sha256) throw new WorkflowError(409,"CAM revision changed.");
    const details={schemaVersion:1,packageId:row.id,manifest:manifest(row),commandHash:digest(input)};
    if (input.action!=="CONSENT" || input.granted) requireBureauDisclosure(match.bureau);
    if(input.action==="CONSENT"){
      if(!["CAM_DRAFT","CAM_APPROVED","QUEUED"].includes(row.status)) throw new WorkflowError(409,"Current CAM draft required.");
      if(row.status==="QUEUED"&&input.granted) throw new WorkflowError(409,"The package is queued for delivery.");
      await event(db,id,actorId,"lender.share_consent",requestKey,{...details,granted:input.granted,note:input.note});
      await db.query(`UPDATE lender_packages SET status=CASE WHEN status='QUEUED' THEN 'CANCELLED' ELSE 'CAM_DRAFT' END,
        consent_event_id=(SELECT id FROM workflow_events WHERE idempotency_key=$2),cam_approval_id=NULL,updated_at=now() WHERE id=$1`,[row.id,requestKey]);
    } else if(input.action==="APPROVE_CAM"){
      const consent=(await db.query("SELECT id,payload FROM workflow_events WHERE id=$1",[row.consent_event_id])).rows[0];
      if(row.status!=="CAM_DRAFT"||!consent?.payload.granted||consent.payload.manifest!==manifest(row))
        throw new WorkflowError(422,"Record sharing consent for this exact CAM and test recipient.");
      await event(db,id,actorId,"lender.cam_approved",requestKey,{...details,consentId:consent.id});
      await db.query(`UPDATE lender_packages SET status='CAM_APPROVED',cam_approval_id=
        (SELECT id FROM workflow_events WHERE idempotency_key=$2),updated_at=now() WHERE id=$1`,[row.id,requestKey]);
    } else {
      if(row.status!=="CAM_APPROVED") throw new WorkflowError(409,"Current CAM approval required to queue this package.");
      await dispatchPrerequisites(db,actorId,id,row.id);
      const exists=await db.query(`SELECT id FROM lender_packages WHERE application_id=$1 AND product_id=$2 AND id<>$3
        AND status IN ('QUEUED','SENDING','ACCEPTED','REPLAY_ACCEPTED','UNKNOWN_DELIVERY')`,[id,row.product_id,row.id]);
      if(exists.rowCount) throw new WorkflowError(409,"This lender already has a dispatch or unresolved delivery.");
      await db.query("UPDATE lender_packages SET status='QUEUED',updated_at=now() WHERE id=$1",[row.id]);
      await event(db,id,actorId,"lender.send_requested",requestKey,{...details,applicationId:id},"lender.send");
    }
  });
}

export async function listLenderPackages(actorId:string,id:string) {
  if(!release02Features().LENDER_V2) return [];
  return transaction(async db=>{
    await staffCase(db,actorId,id);
    return (await db.query(`SELECT p.id,p.status,p.publication_id,p.sha256,p.basis,p.recipient,p.issue,p.provider_message_id,
      p.consent_event_id,p.cam_approval_id,p.mode,c.lender_name,coalesce((e.payload->>'granted')::boolean,false) AS sharing_granted
      FROM lender_packages p JOIN lender_catalog_products c ON c.id=p.product_id
      LEFT JOIN workflow_events e ON e.id=p.consent_event_id
      WHERE p.application_id=$1 ORDER BY p.created_at DESC,p.id`,[id])).rows;
  });
}

export async function readLenderCam(actorId:string,id:string,packageId:string) {
  enabled();
  return transaction(async db=>{
    await staffCase(db,actorId,id);
    const row=await readPackage(db,id,packageId);
    const approved=(await db.query(`SELECT payload FROM workflow_events
      WHERE application_id=$1 AND type='lender.credit_approved' AND payload->>'packageId'=$2`, [id,packageId])).rows[0];
    const binding = approved?.payload.bureauBinding as { id:string; consentId:string }[] | undefined;
    if (binding) {
      await staffCase(db,actorId,id,true);
      const current = await bureauPolicyIn(db,id);
      if (binding.some(source=>!current?.reports.some(report=>report.id===source.id && report.consentId===source.consentId)))
        throw new WorkflowError(409,"Current bureau authorization required to retrieve this CAM.");
    }
    if(!row.object_key) throw new WorkflowError(404,"CAM unavailable.");
    const pdf=await readFile(objectPath(row.object_key));
    if(hashPdf(pdf)!==row.sha256) throw new WorkflowError(409,"CAM integrity check failed.");
    return pdf;
  });
}
