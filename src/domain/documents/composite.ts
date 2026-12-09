import { createHash, randomUUID } from "node:crypto";
import type pg from "pg";

const signatures = {
  FINANCIALS: /^(Trading Account|Balance Sheet|Profit (and|&) Loss (Account|Statement)|Business and Existing Facility Schedule|Supporting Schedules)(?:\s*[|:]|$)/i,
  BANK: /^(Statement of Account|Bank Statement|Current Account Statement)(?:\s*[|:]|$)/i,
  GST: /\bGST REPORT\b|^GST Business Intelligence(?:\s*[|:]|$)/i,
};

type DocumentType = keyof typeof signatures;
type Range = { type: DocumentType; first: number; last: number };
const types = Object.keys(signatures) as DocumentType[];

export function compositeRanges(pages: string[]): Range[] {
  const classified = pages.map(page => {
    const header = page.split("\n").filter(line => line.trim()).slice(0, 6).flatMap(line => line.split("|").map(part => part.trim()));
    return types.filter(type => header.some(line => signatures[type].test(line)));
  });
  if (classified.some(matches => matches.length > 1)) throw new Error("Composite classification requires review");
  if (new Set(classified.flat()).size < 2) return [];
  if (classified.some(matches => matches.length !== 1)) throw new Error("Composite classification requires review");

  const ranges: Range[] = [];
  for (const [index, [type]] of classified.entries()) {
    const preceding = ranges.at(-1);
    if (preceding?.type === type) preceding.last = index + 1;
    else ranges.push({ type, first: index + 1, last: index + 1 });
  }
  if (ranges.length > 12) throw new Error("Composite classification requires review");
  return ranges;
}

export function rangeReplayHash(sourceHash: string, first: number, last: number) {
  return createHash("sha256").update(`${sourceHash}/pages/${first}-${last}`).digest("hex");
}

// The caller owns the extraction lease, case and source row in one transaction.
export async function storeCompositeIn(db: pg.Client, sourceId: string, caseId: string, ranges: Range[], jobId: string) {
  await db.query("UPDATE documents SET type='COMPOSITE',extraction_status='PARSED',issue=NULL,updated_at=now() WHERE id=$1", [sourceId]);
  for (const range of ranges) {
    const documentId = randomUUID();
    await db.query(`INSERT INTO documents(id,application_id,type,sha256,object_key,status,version,mime,size,page_count,parent_id,first_page,last_page)
      SELECT $1,application_id,$2,sha256,object_key,'READY',version,mime,size,$3,id,$4,$5 FROM documents WHERE id=$6`,
    [documentId, range.type, range.last - range.first + 1, range.first, range.last, sourceId]);
    const eventId = randomUUID(), key = "composite-range/" + documentId;
    await db.query(`INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,causation_id,payload,idempotency_key)
      SELECT $1,application_id,actor_id,'document.range_classified',correlation_id,id,$2,$3
      FROM workflow_events WHERE id=(SELECT event_id FROM jobs WHERE id=$4)`,
    [eventId, { schemaVersion: 1, documentId, sourceId, ...range }, key, jobId]);
    await db.query("INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,'document.extract',$3,$4)",
      [randomUUID(), eventId, { schemaVersion: 1, documentId }, key]);
  }
  await db.query("UPDATE applications SET version=version+1,current_analysis_id=NULL,updated_at=now() WHERE id=$1", [caseId]);
  await db.query("UPDATE jobs SET status='SUCCEEDED',lease_token=NULL,lease_until=NULL,updated_at=now() WHERE id=$1", [jobId]);
}
