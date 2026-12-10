import { mockBureauEnabled } from "../bureau/service";
import { authHash,validToken } from "../borrower/crypto";
import { randomUUID, createHash } from "node:crypto";
import { z } from "zod";
import { database } from "../../server/db";
import { storePdf } from "../../adapters/private-storage";
import { WorkflowError } from "../../workflows/transition";

export async function uploadPdf(actorId: string|null, applicationId: string, file: File, key: string, replacesId?: string, borrowerToken?:string,declaredType?:string) {
  if(declaredType&&!["FINANCIALS","BANK","GST","BUREAU"].includes(declaredType))throw new WorkflowError(400,"Choose a supported document type.");
  if (!z.uuid().safeParse(applicationId).success) throw new WorkflowError(404, "Case unavailable");
  if (!key || key.length > 200) throw new WorkflowError(400, "Idempotency-Key required");
  if (replacesId && !z.uuid().safeParse(replacesId).success) throw new WorkflowError(400, "Invalid replacement");
  if (!file.name.toLowerCase().endsWith(".pdf") || file.type !== "application/pdf" || file.size < 1 || file.size > 20 * 1024 * 1024)
    throw new WorkflowError(400, "Upload a PDF of up to 20 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  if (bytes.subarray(0,5).toString() !== "%PDF-") throw new WorkflowError(400, "Invalid PDF signature.");
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  return database().$transaction(async tx => {
    const actor = actorId?await tx.user.findFirst({ where: { id: actorId, active: true } }):null;
    if(!actor&&(!borrowerToken||!validToken(borrowerToken)))throw new WorkflowError(401,"Sign in required.");
    const apps = await tx.$queryRaw<{ id: string; tenant_id: string; analyst_id: string | null; state: string; borrower_profile_ready:boolean }[]>`
      SELECT * FROM applications WHERE id=${applicationId}::uuid FOR UPDATE`;
    const app = apps[0];
    if(!app)throw new WorkflowError(404,"Case unavailable.");
    if (declaredType === "BUREAU" && (!mockBureauEnabled() || actor?.role !== "ANALYST" ||
        app.analyst_id !== actor.id || app.tenant_id !== actor.tenantId || replacesId)) {
      throw new WorkflowError(404, "Synthetic bureau upload unavailable.");
    }
    if(actor) {
      if(app.tenant_id!==actor.tenantId||(actor.role!=="ADMIN"&&(actor.role!=="ANALYST"||app.analyst_id!==actor.id)))throw new WorkflowError(404,"Case unavailable.");
    }else{
      const sessions=await tx.$queryRaw<{id:string}[]>`SELECT s.id FROM borrower_sessions s JOIN invitations i ON i.id=s.invitation_id AND i.application_id=s.application_id
       WHERE s.session_hash=${authHash("session",borrowerToken!)} AND s.application_id=${applicationId}::uuid AND s.revoked_at IS NULL AND s.expires_at>now()
       AND s.last_seen_at>now()-interval '30 minutes' AND i.revoked_at IS NULL AND i.expires_at>now() FOR UPDATE OF s`;
      if(!sessions.length)throw new WorkflowError(404,"Case unavailable or session expired.");
      if(!(["ONBOARDING","COLLECTING"].includes(app.state)||app.borrower_profile_ready&&["ASSESSING","CREDIT_REVIEW"].includes(app.state)))throw new WorkflowError(422,"This case is with the analyst. Request assistance for changes.");
    }
    const eventKey = "upload/" + key;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${eventKey},0))::text`;
    const previous = await tx.workflow_events.findUnique({ where: { idempotency_key: eventKey } });
    if (previous) {
      const payload = previous.payload as { documentId: string; sha256: string; replacesId: string | null;declaredType?:string|null };
      if (previous.application_id !== applicationId || previous.actor_id !== actorId || payload.sha256 !== sha256 || payload.replacesId !== (replacesId ?? null) || (payload.declaredType??null)!==(declaredType??null))
        throw new WorkflowError(409, "Idempotency key already used.");
      return { id: payload.documentId, duplicate: true };
    }
    if (!["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW","CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED","SUBMITTED"].includes(app.state))
      throw new WorkflowError(422, "Document changes require credit review.");
    const duplicate = await tx.documents.findFirst({ where: { application_id: applicationId, sha256, parent_id: null } });
    if (duplicate) { if(replacesId)throw new WorkflowError(409,duplicate.id===replacesId?"This is the same PDF as the document being replaced. Choose a corrected file with different contents. If the profile was corrected instead, use Retry extraction.":"This PDF already exists on this case. Choose a different corrected PDF; no replacement was made.");if(declaredType&&duplicate.declared_type&&declaredType!==duplicate.declared_type)throw new WorkflowError(409,"This PDF was already uploaded in a different document category.");return { id: duplicate.id, duplicate: true }; }
    const replacement = replacesId ? await tx.documents.findFirst({ where: { id: replacesId, application_id: applicationId, parent_id: null } }) : null;
    if (replacesId && !replacement) throw new WorkflowError(404, "Replacement unavailable.");
    if(replacement&&await tx.documents.findFirst({where:{replaces_id:replacement.id}}))throw new WorkflowError(409,"This document has already been replaced. Refresh and replace its current version.");
    const id = randomUUID(), eventId = randomUUID(), objectKey = applicationId + "/" + sha256 + ".pdf";
    await storePdf(objectKey, bytes);
    await tx.documents.create({ data: { id, application_id: applicationId, sha256, object_key: objectKey,
      mime: "application/pdf", size: file.size, declared_type:declaredType, replaces_id: replacesId, version: (replacement?.version ?? 0) + 1 } });
    await tx.applications.update({ where: { id: applicationId }, data: { version: { increment: 1 }, ...(declaredType==="BUREAU" ? {} : {current_analysis_id: null}), updated_at: new Date() } });
    await tx.workflow_events.create({ data: { id: eventId, application_id: applicationId, actor_id: actorId,
      type: "document.uploaded", correlation_id: randomUUID(), idempotency_key: eventKey,
      payload: { schemaVersion: 1, documentId: id, sha256, replacesId: replacesId ?? null,declaredType:declaredType??null } } });
    // Use the database clock for queue eligibility, including with a remote/local-VM database.
    await tx.$executeRaw`INSERT INTO jobs(id,event_id,type,idempotency_key,payload)
      VALUES(${randomUUID()}::uuid,${eventId}::uuid,'document.inspect',${eventKey},${JSON.stringify({schemaVersion:1,documentId:id})}::jsonb)`;
    return { id, duplicate: false };
  }, { timeout: 15000 });
}
