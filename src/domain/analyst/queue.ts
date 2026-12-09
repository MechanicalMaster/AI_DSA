import { transaction } from "../cam/service";
import { WorkflowError } from "../../workflows/transition";
export async function analystQueue(actorId:string) {
 return transaction(async db=>{
  const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];if(!actor||!["ADMIN","ANALYST"].includes(actor.role))throw new WorkflowError(403,"Staff access required.");
  const cases=(await db.query(`SELECT a.id,a.state,a.version,COALESCE(a.business_name,b.display_name) AS display_name,
   (SELECT count(*)::int FROM documents d WHERE d.application_id=a.id AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) AND (d.status IN ('MANUAL_REVIEW','REJECTED') OR d.extraction_status='MANUAL_REVIEW')) AS blocked,
   (SELECT count(*)::int FROM documents d WHERE d.application_id=a.id AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) AND (d.status='QUARANTINED' OR d.status='READY' AND d.extraction_status='PENDING')) AS processing,
   (SELECT count(*)::int FROM documents d WHERE d.application_id=a.id AND d.status='READY' AND d.extraction_status='PARSED' AND d.type<>'COMPOSITE' AND NOT EXISTS(SELECT 1 FROM documents n WHERE n.replaces_id IN (d.id,d.parent_id)) AND NOT EXISTS(SELECT 1 FROM document_reviews r WHERE r.document_id=d.id AND r.source_hash=d.sha256)) AS review_ready,
   (SELECT count(*)::int FROM credit_findings f WHERE f.application_id=a.id AND f.status<>'RESOLVED') AS findings
   FROM applications a JOIN borrowers b ON b.id=a.borrower_id WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) ORDER BY a.updated_at DESC LIMIT 100`,[actor.tenant_id,actor.role,actor.id])).rows;
  const tasks=(await db.query(`SELECT t.id,t.application_id,t.kind,t.status,t.created_at,COALESCE(a.business_name,b.display_name) AS display_name FROM manual_tasks t JOIN applications a ON a.id=t.application_id JOIN borrowers b ON b.id=a.borrower_id WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) AND t.status='OPEN' ORDER BY t.created_at`,[actor.tenant_id,actor.role,actor.id])).rows;
  const appointments=(await db.query(`SELECT m.id,m.application_id,m.title,m.status,m.scheduled_start,COALESCE(a.business_name,b.display_name) AS display_name FROM merchant_meetings m JOIN applications a ON a.id=m.application_id JOIN borrowers b ON b.id=a.borrower_id WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) AND m.status IN ('SCHEDULED','IN_PROGRESS') ORDER BY m.scheduled_start LIMIT 100`,[actor.tenant_id,actor.role,actor.id])).rows;
  const followups=(await db.query(`SELECT f.id,f.meeting_id,f.application_id,f.title,f.due_at,COALESCE(a.business_name,b.display_name) AS display_name FROM meeting_followups f JOIN applications a ON a.id=f.application_id JOIN borrowers b ON b.id=a.borrower_id WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) AND f.status='OPEN' ORDER BY f.due_at LIMIT 100`,[actor.tenant_id,actor.role,actor.id])).rows;
  return {cases,tasks,appointments,followups};
 });
}
