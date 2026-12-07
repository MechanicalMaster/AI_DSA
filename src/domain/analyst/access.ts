import type pg from "pg";
import { WorkflowError } from "../../workflows/transition";
export async function staffCase(db:pg.Client,actorId:string,id:string,assignedOnly=false) {
 const app=(await db.query("SELECT a.*,COALESCE(a.business_name,b.display_name) AS display_name FROM applications a JOIN borrowers b ON b.id=a.borrower_id WHERE a.id=$1 FOR UPDATE OF a",[id])).rows[0];
 const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active",[actorId])).rows[0];
 if(!app||!actor||app.tenant_id!==actor.tenant_id||(assignedOnly?actor.role!=="ANALYST"||app.analyst_id!==actor.id:actor.role!=="ADMIN"&&(actor.role!=="ANALYST"||app.analyst_id!==actor.id)))throw new WorkflowError(404,"Case unavailable or not assigned to you.");
 return {app,actor};
}
