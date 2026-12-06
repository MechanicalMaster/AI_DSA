import pg from "pg";
import { randomUUID,createHash } from "node:crypto";
import { z } from "zod";
import { transaction } from "../cam/service";
import { authHash,opaqueToken } from "../borrower/crypto";
import { WorkflowError } from "../../workflows/transition";
import { PreviewRow,readLeadWorkbook } from "./xlsx";
async function admin(db:pg.Client,id:string) {
 const actor=(await db.query("SELECT * FROM users WHERE id=$1 AND active AND role='ADMIN' FOR SHARE",[id])).rows[0];
 if(!actor)throw new WorkflowError(403,"Active admin access required.");return actor;
}
export async function previewLeads(actorId:string,file:File) {
 if(!file.name.toLowerCase().endsWith(".xlsx")||file.size<1||file.size>2*1024*1024)throw new WorkflowError(400,"Upload an XLSX of at most 2 MB.");
 // Authorize before parsing hostile workbook bytes.
 await transaction(async db=>{await admin(db,actorId);});
 const bytes=Buffer.from(await file.arrayBuffer());let rows:PreviewRow[];
 try{rows=await readLeadWorkbook(bytes);}catch(error){throw new WorkflowError(400,error instanceof Error?error.message:"Invalid workbook.");}
 return transaction(async db=>{
  const actor=await admin(db,actorId),seenRef=new Set<string>(),seenPhone=new Set<string>();
  for(const row of rows)if(row.data) {
   const d=row.data,key=d.business_normalized+"\0"+d.phone;
   const existing=(await db.query("SELECT id FROM leads WHERE tenant_id=$1 AND (lead_ref=$2 OR ($3::text IS NOT NULL AND business_normalized=$4 AND phone=$3)) LIMIT 1",[actor.tenant_id,d.lead_ref,d.phone,d.business_normalized])).rowCount;
   if(existing||seenRef.has(d.lead_ref)||(d.phone&&seenPhone.has(key))){row.duplicate=true;row.reason="Existing reference or normalized business/phone pair; stored record will be retained.";}
   seenRef.add(d.lead_ref);if(d.phone)seenPhone.add(key);
  }
  const id=randomUUID(),token=opaqueToken();
  await db.query("INSERT INTO lead_import_previews(id,tenant_id,actor_id,token_hash,file_hash,rows_json) VALUES($1,$2,$3,$4,$5,$6)",[id,actor.tenant_id,actorId,authHash("lead-preview",token),createHash("sha256").update(bytes).digest("hex"),JSON.stringify(rows)]);
  return {previewToken:token,rows,valid:rows.filter(r=>r.data&&!r.duplicate).length,invalid:rows.filter(r=>r.errors.length).length,duplicates:rows.filter(r=>r.duplicate).length};
 });
}
export async function commitLeads(actorId:string,raw:unknown) {
 const input=z.object({previewToken:z.string().regex(/^[A-Za-z0-9_-]{43}$/),requestId:z.uuid()}).strict().parse(raw);
 return transaction(async db=>{
  const actor=await admin(db,actorId);
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["lead-import/"+actor.tenant_id]);
  const preview=(await db.query("SELECT *,expires_at>now() AS current FROM lead_import_previews WHERE token_hash=$1 AND actor_id=$2 AND tenant_id=$3 FOR UPDATE",[authHash("lead-preview",input.previewToken),actorId,actor.tenant_id])).rows[0];
  if(!preview)throw new WorkflowError(404,"Preview unavailable.");
  const prior=(await db.query("SELECT result_json FROM lead_import_runs WHERE preview_id=$1",[preview.id])).rows[0];if(prior)return prior.result_json;
  if(!preview.current)throw new WorkflowError(409,"Preview expired. Upload the workbook again.");
  const rows=preview.rows_json as PreviewRow[];let imported=0,skipped=0;const invalid=rows.filter(r=>r.errors.length).length,leadIds:string[]=[];
  for(const row of rows) {
   if(!row.data||row.errors.length)continue;if(row.duplicate){skipped++;continue;}
   const d=row.data,id=randomUUID();
   const inserted=(await db.query(`INSERT INTO leads(id,tenant_id,lead_ref,business_name,business_normalized,contact_name,phone,email,city,category,import_preview_id,source_row)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING RETURNING id`,[id,actor.tenant_id,d.lead_ref,d.business_name,d.business_normalized,d.contact_name,d.phone,d.email,d.city,d.category,preview.id,row.row])).rowCount;
   if(!inserted){skipped++;continue;}imported++;leadIds.push(id);
   await db.query("INSERT INTO lead_events(id,lead_id,actor_id,type,payload,idempotency_key) VALUES($1,$2,$3,'lead.imported',$4,$5)",[randomUUID(),id,actorId,{schemaVersion:1,previewId:preview.id,sourceRow:row.row,fileHash:preview.file_hash},"lead-imported/"+id]);
  }
  const result={imported,skipped,invalid,leadIds};
  await db.query("INSERT INTO lead_import_runs(id,preview_id,actor_id,result_json) VALUES($1,$2,$3,$4)",[randomUUID(),preview.id,actorId,result]);return result;
 });
}
