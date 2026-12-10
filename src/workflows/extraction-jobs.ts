import { ingestBureauPdfIn } from "../domain/bureau/intake";
import { bureauPdfHeader } from "../domain/bureau/pdf";
import { compositeRanges, rangeReplayHash, storeCompositeIn } from "../domain/documents/composite";
import { release02Features } from "../domain/release02/features";
import {demoIdentityIn,identityWarning} from "../domain/applications/identity-warning";
import { extractionDiagnostic } from "../domain/documents/extraction-diagnostic";
import { financialColumnSource } from "../domain/financials/columns";
import { deriveFinancialFields } from "../domain/financials/derive";
import { aggregateBankStatement } from "../domain/banking/aggregate";
import { confirmedGstin } from "../domain/applications/gst-identity";
import { randomUUID, createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import pg from "pg";
import { objectPath } from "../adapters/private-storage";
import { pdfPages } from "../adapters/pdf-pages";
import { extractionAdapter, ExtractionAdapter, ExtractionUnavailable, promptVersion } from "../adapters/extraction";
import { validateExtraction, normalizedValue, Extraction } from "../domain/extraction/schema";
import { jobConnection } from "./document-jobs";

export async function claimExtractionJob(db: pg.Client) {
  await db.query(`WITH expired AS (
    UPDATE jobs SET status='MANUAL_REVIEW',lease_token=NULL,lease_until=NULL,last_error='Extraction lease exhausted'
    WHERE type='document.extract' AND status='RUNNING' AND lease_until<now() AND attempt>=3 RETURNING payload
  ) UPDATE documents SET extraction_status='MANUAL_REVIEW',issue='Extraction interrupted. Request a retry.'
    WHERE id::text IN (SELECT payload->>'documentId' FROM expired) AND extraction_status='PENDING'`);
  return (await db.query(`WITH candidate AS (
    SELECT id FROM jobs WHERE type='document.extract' AND attempt<3 AND
    ((status='PENDING' AND run_after<=now()) OR (status='RUNNING' AND lease_until<now()))
    ORDER BY run_after,id FOR UPDATE SKIP LOCKED LIMIT 1
  ) UPDATE jobs SET status='RUNNING',attempt=attempt+1,lease_until=now()+interval '60 seconds',
    lease_token=$1,updated_at=now() FROM candidate WHERE jobs.id=candidate.id RETURNING jobs.*`,[randomUUID()])).rows[0];
}

export async function processExtractionJob(job: {id:string;lease_token:string;payload:unknown},
  adapter: ExtractionAdapter = extractionAdapter) {
  const db = await jobConnection();
  let documentId: string | undefined;
  let runId: string | undefined;
  const heartbeat = setInterval(() => { void db.query(
    "UPDATE jobs SET lease_until=now()+interval '60 seconds' WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now()",
    [job.id,job.lease_token]).catch(()=>{}); },15000);
  try {
    documentId = z.object({schemaVersion:z.literal(1),documentId:z.uuid()}).parse(job.payload).documentId;
    const doc = (await db.query(`SELECT d.*, COALESCE(a.business_name,b.display_name) AS display_name FROM documents d
      JOIN applications a ON a.id=d.application_id JOIN borrowers b ON b.id=a.borrower_id WHERE d.id=$1`,[documentId])).rows[0];
    if (!doc || doc.status !== "READY") throw new Error("Scanned document required");
    if (doc.extraction_status === "PARSED") {
      await db.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2 AND lease_until>now()",[job.id,job.lease_token]);
      return;
    }
    const bytes = await readFile(objectPath(doc.object_key));
    if (createHash("sha256").update(bytes).digest("hex") !== doc.sha256) throw new Error("Integrity mismatch");
    const sourcePages = await pdfPages(bytes);
    if (doc.declared_type === "BUREAU" || sourcePages.some(page => page.includes(bureauPdfHeader))) {
      await db.query("BEGIN");
      await db.query("SELECT id FROM applications WHERE id=$1 FOR UPDATE", [doc.application_id]);
      const owned = (await db.query(`SELECT id FROM jobs WHERE id=$1 AND lease_token=$2
        AND status='RUNNING' AND lease_until>now() FOR UPDATE`, [job.id, job.lease_token])).rowCount;
      const current = (await db.query(`SELECT * FROM documents d WHERE d.id=$1 AND NOT EXISTS
        (SELECT 1 FROM documents n WHERE n.replaces_id=d.id) FOR UPDATE`, [doc.id])).rows[0];
      if (!owned || !current || current.extraction_status!=="PENDING" || current.sha256!==doc.sha256) {
        await db.query("ROLLBACK");
        return;
      }
      let parsed = false;
      if (doc.declared_type === "BUREAU") {
        await db.query("SAVEPOINT bureau_import");
        try {
          parsed = await ingestBureauPdfIn(db, doc, sourcePages);
        } catch {
          await db.query("ROLLBACK TO SAVEPOINT bureau_import");
        }
      }
      const issue = parsed ? null : "Synthetic bureau PDF needs team review. Check the subject, consent and report content.";
      await db.query("UPDATE documents SET type='BUREAU',extraction_status=$2,issue=$3,updated_at=now() WHERE id=$1",
        [doc.id, parsed ? "PARSED" : "MANUAL_REVIEW", issue]);
      await db.query("UPDATE jobs SET status=$2,lease_token=NULL,lease_until=NULL,last_error=$3,updated_at=now() WHERE id=$1",
        [job.id, parsed ? "SUCCEEDED" : "MANUAL_REVIEW", issue]);
      await db.query("COMMIT");
      return;
    }
    const offset = doc.parent_id ? doc.first_page - 1 : 0;
    const pages = doc.parent_id ? sourcePages.slice(offset, doc.last_page) : sourcePages;
    const rangeHash = doc.parent_id ? rangeReplayHash(doc.sha256, doc.first_page, doc.last_page) : doc.sha256;
    const originalPage = (page: number) => page + offset;
    if (!doc.parent_id && !doc.declared_type && release02Features().INTELLIGENCE_02A) {
      const ranges = compositeRanges(pages);
      if (ranges.length) {
        await db.query("BEGIN");
        const owned = (await db.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE", [job.id, job.lease_token])).rowCount;
        if (!owned) {
          await db.query("ROLLBACK");
          return;
        }
        const app = (await db.query("SELECT state FROM applications WHERE id=$1 FOR UPDATE", [doc.application_id])).rows[0];
        const current = (await db.query(`SELECT * FROM documents d WHERE d.id=$1 AND NOT EXISTS
          (SELECT 1 FROM documents n WHERE n.replaces_id=d.id) FOR UPDATE`, [doc.id])).rows[0];
        if (!current || current.sha256 !== doc.sha256 || current.status !== "READY" ||
            current.extraction_status !== "PENDING" || current.version !== doc.version ||
            !["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state)) {
          throw new Error("Stale composite classification");
        }
        await storeCompositeIn(db, doc.id, doc.application_id, ranges, job.id);
        await db.query("COMMIT");
        return;
      }
    }
    let extraction: Extraction | undefined;
    for (let attempt=0;attempt<2;attempt++) {
      runId=randomUUID();
      const started=Date.now();
      await db.query(`INSERT INTO model_runs(id,case_id,document_id,model,mode,prompt_version,schema_version,input_hash,status)
        VALUES($1,$2,$3,$4,$5,$6,4,$7,'RUNNING')`,
        [runId,doc.application_id,doc.id,process.env.MODE==="live" ? process.env.LLM_MODEL : "recorded-replay",
          process.env.MODE==="live" ? "live":"replay",promptVersion,doc.sha256]);
      try {
        const output=await adapter({pdf:bytes,hash:rangeHash,pages,retry:attempt>0,sourceRange:Boolean(doc.parent_id)});
        await db.query("UPDATE model_runs SET provider_id=$1,duration_ms=$2 WHERE id=$3",[output.providerId,Date.now()-started,runId]);
        extraction=validateExtraction(output.raw,pages,doc.display_name,await confirmedGstin(db,doc.application_id),await demoIdentityIn(db,doc.application_id));
        if (doc.parent_id && extraction.docType !== doc.type) throw new Error("Composite classification requires review");
        if(extraction.docType==="FINANCIALS")deriveFinancialFields(extraction.fields);
        break;
      } catch (error) {
        const diagnostic=extractionDiagnostic(error);
        await db.query("UPDATE model_runs SET status=$1,duration_ms=$2,issue_code=$4,issue_message=$5 WHERE id=$3",
          [error instanceof ExtractionUnavailable ? "ERROR":"INVALID",Date.now()-started,runId,diagnostic.code,diagnostic.message]);
        if (error instanceof ExtractionUnavailable || attempt===1) throw error;
      }
    }
    if (!extraction) throw new Error("Extraction invalid");
    await db.query("BEGIN");
    const owned=(await db.query("SELECT id FROM jobs WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() FOR UPDATE",[job.id,job.lease_token])).rowCount;
    if (!owned) {
      await db.query("UPDATE model_runs SET status='STALE' WHERE id=$1",[runId]);
      await db.query("COMMIT"); return;
    }
    const app=(await db.query("SELECT a.state,COALESCE(a.business_name,b.display_name) AS display_name FROM applications a JOIN borrowers b ON b.id=a.borrower_id WHERE a.id=$1 FOR UPDATE OF a",[doc.application_id])).rows[0];
    const current=(await db.query("SELECT * FROM documents WHERE id=$1 FOR UPDATE",[doc.id])).rows[0];
    const replaced=(await db.query("SELECT id FROM documents WHERE replaces_id IN ($1,$2)",[doc.id,doc.parent_id])).rowCount;
    if (current.sha256!==doc.sha256 || current.version!==doc.version || current.status!=="READY" || replaced ||
        !["DRAFT","ONBOARDING","COLLECTING","ASSESSING","CREDIT_REVIEW"].includes(app.state)) {
      await db.query("UPDATE model_runs SET status='STALE' WHERE id=$1",[runId]);
      await db.query("UPDATE jobs SET status='MANUAL_REVIEW',last_error='Stale extraction discarded',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
      await db.query("COMMIT"); return;
    }
    validateExtraction(extraction,pages,app.display_name,await confirmedGstin(db,doc.application_id),await demoIdentityIn(db,doc.application_id));
    for (const [index,text] of pages.entries()) await db.query(
      "INSERT INTO document_pages(document_id,page,text,source_hash) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING",[doc.id,originalPage(index+1),text,doc.sha256]);
    const bank=extraction.bankStatement ? aggregateBankStatement(extraction.bankStatement,pages) : null;
    if(bank) await db.query(`INSERT INTO bank_statement_extractions(document_id,application_id,model_run_id,source_hash,payload)
      VALUES($1,$2,$3,$4,$5)`,[doc.id,doc.application_id,runId,doc.sha256,{
        ...bank,
        statement: {
          ...bank.statement,
          periodPage: originalPage(bank.statement.periodPage), openingPage: originalPage(bank.statement.openingPage),
          transactions: bank.statement.transactions.map(row => ({ ...row, page: originalPage(row.page) })),
        },
        months: bank.months.map(month => ({ ...month, pages: month.pages.map(originalPage) })),
      }]);
    const financial=extraction.docType==="FINANCIALS"?deriveFinancialFields(extraction.fields):[];
    const fields=[...extraction.fields,...financial.map(d=>d.field)];
    const factIds=new Map<string,string>();
    if(bank) for(const month of bank.months.filter(m=>m.complete)) {
      const row=bank.statement.transactions.find(t=>t.sequence===month.sequences[0]);
      for(const [suffix,value] of [["opening",month.opening],["credits",month.credits],["debits",month.debits],["closing",month.closing]] as const)
        fields.push({key:`bank_${suffix}`,period:month.month,value,unit:"INR",page:row?.page??bank.statement.periodPage,
          quote:row?.quote??bank.statement.periodQuote,confidence:month.confidence});
    }
    for (const field of fields) {
      const derivation=financial.find(d=>d.field===field);
      const column=extraction.docType==="FINANCIALS"&&!derivation?financialColumnSource(field,pages):null;
      const evidenceId=randomUUID(),factId=randomUUID();
      await db.query(`INSERT INTO evidence(id,application_id,source_kind,source_id,document_id,source_hash,locator,quote)
        VALUES($1,$2,'DOCUMENT',$3,$3,$4,$5,$6)`,
        [evidenceId,doc.application_id,doc.id,doc.sha256,{schemaVersion:bank||derivation?2:1,page:originalPage(field.page),...(doc.parent_id?{originalDocumentId:doc.parent_id,firstPage:doc.first_page,lastPage:doc.last_page}:{}),...(bank?{aggregationMethod:bank.method,month:field.period,pages:bank.months.find(m=>m.month===field.period)?.pages.map(originalPage)}:derivation?{aggregationMethod:"financial-normalization-v1",pages:[...new Set(derivation.inputs.map(i=>originalPage(i.page)))]}: {})},field.quote]);
      await db.query(`INSERT INTO facts(id,application_id,key,entity_key,period,value_json,unit,origin,status,evidence_id,model_run_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,'EXTRACTED',$8,$9,$10)`,
        [factId,doc.application_id,field.key,doc.application_id,field.period,
          {schemaVersion:bank||derivation?2:1,value:normalizedValue(field),sourceValue:bank||derivation?null:field.value,sourceUnit:field.unit,confidence:field.confidence,...(column?{sourceMapping:{method:"comparative-column-v1",periods:column.periods,column:column.periods.indexOf(field.period)+1}}:{}),...(bank?{derivation:{method:bank.method,documentId:doc.id,month:field.period,transactionSequences:bank.months.find(m=>m.month===field.period)?.sequences}}:derivation?{derivation:{method:"financial-normalization-v1",documentId:doc.id,inputs:derivation.inputs.map(i=>({...i,page:originalPage(i.page),factId:factIds.get(i.key+"/"+i.period)}))}}:{})},
          field.unit==="INR_LAKH"?"INR":field.unit,field.value===null?"UNKNOWN":"REVIEW_REQUIRED",evidenceId,runId]);
      factIds.set(field.key+"/"+field.period,factId);
    }
    const warning=identityWarning(extraction.entity,app.display_name,extraction.fields.find(f=>f.key==='gst_entity_gstin')?.value,await confirmedGstin(db,doc.application_id),await demoIdentityIn(db,doc.application_id));
    await db.query("UPDATE documents SET extraction_status='PARSED',type=$1,entity=$2,period=$3,issue=$5,updated_at=now() WHERE id=$4",
      [extraction.docType,extraction.entity,extraction.period,doc.id,warning]);
    await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1",[doc.application_id]);
    const eventId=randomUUID();
    await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,causation_id,payload,idempotency_key)
      SELECT $1,$2,actor_id,'document.parsed',correlation_id,id,$3,$4 FROM workflow_events WHERE id=(SELECT event_id FROM jobs WHERE id=$5)`,
      [eventId,doc.application_id,{schemaVersion:1,documentId:doc.id,modelRunId:runId,mode:process.env.MODE==="live"?"live":"replay"},"parsed/"+doc.id,job.id]);
    await db.query(`INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,'document.parsed',$3,$4)`,
      [randomUUID(),eventId,{schemaVersion:1,applicationId:doc.application_id,documentId:doc.id},"parsed/"+doc.id]);
    await db.query("UPDATE model_runs SET status='SUCCEEDED',issue_code=$2,issue_message=$3 WHERE id=$1",[runId,warning?'IDENTITY_WARNING':null,warning]);
    await db.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL WHERE id=$1",[job.id]);
    await db.query("COMMIT");
  } catch (error) {
    const diagnostic=extractionDiagnostic(error);
    await db.query("ROLLBACK");
    if (runId) await db.query("UPDATE model_runs SET status='ERROR',issue_code=$2,issue_message=$3 WHERE id=$1 AND status='RUNNING'",[runId,diagnostic.code,diagnostic.message]);
    await db.query(`WITH failed AS (
      UPDATE jobs SET status='MANUAL_REVIEW',last_error=$4,updated_at=now(),
      lease_token=NULL,lease_until=NULL WHERE id=$1 AND lease_token=$2 AND status='RUNNING' AND lease_until>now() RETURNING id
    ) UPDATE documents SET extraction_status='MANUAL_REVIEW',issue=$5,updated_at=now()
      WHERE id=$3 AND extraction_status<>'PARSED' AND EXISTS(SELECT 1 FROM failed)`,[job.id,job.lease_token,documentId??null,diagnostic.code,diagnostic.message]);
  } finally { clearInterval(heartbeat); await db.end(); }
}
