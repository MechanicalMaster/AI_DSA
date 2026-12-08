import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { borrowerCase } from "../helpers/borrower-case";
import { database } from "../../src/server/db";
import { jobConnection } from "../../src/workflows/document-jobs";
import { visibleCase } from "../../src/domain/applications/cases";
import { uploadPdf } from "../../src/domain/documents/upload";
import { requestAnalysis } from "../../src/domain/financials/snapshots";
import { staffTicket, staffFromTicket, verifyPassword } from "../../src/server/staff";
import { analystQueue } from "../../src/domain/analyst/queue";
import { meetings } from "../../src/domain/meetings/service";

test.afterAll(async () => { await database().$disconnect(); });

test("new field role cannot inherit analyst reads, uploads, calculations or existing staff sessions", async () => {
  const c = await borrowerCase(), db = database(), q = await jobConnection();
  const field = await db.user.create({ data: { tenantId: c.admin.tenantId, authSubject: "field-" + randomUUID(), role: "FIELD_EXECUTIVE" } });
  try {
    // Even an incorrectly assigned analyst_id must not grant the field role access.
    await q.query("UPDATE applications SET analyst_id=$2 WHERE id=$1", [c.id, field.id]);
    expect(await visibleCase(field.id, c.id)).toBeNull();
    await expect(analystQueue(field.id)).rejects.toMatchObject({ status: 403 });
    await expect(meetings(field.id, c.id)).rejects.toMatchObject({ status: 404 });
    await expect(requestAnalysis(field.id, c.id)).rejects.toMatchObject({ status: 404 });
    await expect(uploadPdf(field.id, c.id, new File(["%PDF-1.7 synthetic"], "source.pdf", { type: "application/pdf" }), randomUUID())).rejects.toMatchObject({ status: 404 });
    expect(await db.documents.count({ where: { application_id: c.id } })).toBe(0);
    const analyst = await db.user.findUniqueOrThrow({ where: { authSubject: "demo-analyst" } });
    await db.user.update({ where: { id: analyst.id }, data: { role: "FIELD_EXECUTIVE" } });
    try {
      expect(await staffFromTicket(staffTicket("demo-analyst"))).toBeNull();
      expect(await verifyPassword("demo-analyst", process.env.ANALYST_PASSWORD!)).toBeNull();
    } finally { await db.user.update({ where: { id: analyst.id }, data: { role: "ANALYST" } }); }
  } finally {
    await q.query("UPDATE applications SET analyst_id=NULL WHERE id=$1", [c.id]);
    await db.user.delete({ where: { id: field.id } });
    await q.end();
  }
});

test("consent is explicit, append-only, case/tenant/session scoped and does not imply other purposes", async () => {
  const c = await borrowerCase(), other = await borrowerCase(), q = await jobConnection();
  try {
    expect((await q.query("SELECT count(*)::int AS n FROM release_consent_events WHERE application_id=$1", [c.id])).rows[0].n).toBe(0);
    const insert = (options: { id?: string; tenant?: string; session?: string; actor?: string; scope?: string; purpose?: string; granted?: boolean; request?: string } = {}) => q.query(
      `INSERT INTO release_consent_events(id,application_id,tenant_id,scope,purpose,granted,actor_id,borrower_session_id,policy_version,note,request_id)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,'test-v1','Explicit synthetic participant decision',$9) RETURNING *`,
      [options.id ?? randomUUID(), c.id, options.tenant ?? c.admin.tenantId, options.scope ?? "DIY", options.purpose ?? "RECORD", options.granted ?? true,
       options.session ? null : options.actor ?? c.admin.id, options.session ?? null, options.request ?? randomUUID()]);
    const first = (await insert()).rows[0];
    const revoked = (await insert({ granted: false })).rows[0];
    expect(BigInt(revoked.sequence)).toBeGreaterThan(BigInt(first.sequence));
    expect((await q.query("SELECT granted FROM release_consent_events WHERE application_id=$1 AND purpose='RECORD' ORDER BY sequence DESC LIMIT 1", [c.id])).rows[0].granted).toBe(false);
    expect((await q.query("SELECT count(*)::int AS n FROM release_consent_events WHERE application_id=$1 AND purpose='RETAIN_AUDIO'", [c.id])).rows[0].n).toBe(0);
    await expect(q.query("UPDATE release_consent_events SET granted=true WHERE id=$1", [revoked.id])).rejects.toThrow("Immutable history");
    await expect(q.query("DELETE FROM release_consent_events WHERE id=$1", [first.id])).rejects.toThrow("Immutable history");
    await expect(insert({ request: first.request_id })).rejects.toThrow();
    await expect(insert({ tenant: randomUUID() })).rejects.toThrow();
    await expect(insert({ purpose: "PHOTO" })).rejects.toThrow();
    await expect(insert({ purpose: "REMINDER" })).rejects.toThrow();
    const otherSession = (await q.query("SELECT id FROM borrower_sessions WHERE application_id=$1", [other.id])).rows[0].id;
    await expect(insert({ session: otherSession })).rejects.toThrow();
    const session = (await q.query("SELECT id FROM borrower_sessions WHERE application_id=$1", [c.id])).rows[0].id;
    await insert({ session });
    await q.query("UPDATE borrower_sessions SET revoked_at=now() WHERE id=$1", [session]);
    await expect(insert({ session })).rejects.toThrow("Verified consent session required");
  } finally { await q.end(); }
});

test("interaction provenance maps only matching immutable sources and preserves original evidence", async () => {
  const c = await borrowerCase(), other = await borrowerCase(), q = await jobConnection();
  try {
    const session = (await q.query("SELECT id FROM borrower_sessions WHERE application_id=$1", [c.id])).rows[0].id;
    const message = randomUUID(), evidence = randomUUID();
    await q.query(`INSERT INTO borrower_messages(id,application_id,session_id,client_message_id,field,value,basis_hash)
      VALUES($1,$2,$3,$4,'funding_purpose','Inventory','test-basis')`, [message,c.id,session,randomUUID()]);
    await q.query(`INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote)
      VALUES($1,$2,'INTERACTION',$3,'original-hash','{"schemaVersion":1}','Inventory')`, [evidence,c.id,message]);
    const link = (await q.query("SELECT * FROM interaction_evidence_sources WHERE evidence_id=$1", [evidence])).rows[0];
    expect(link.kind).toBe("DIY_TURN"); expect(link.borrower_message_id).toBe(message);
    expect((await q.query("SELECT source_hash,quote FROM evidence WHERE id=$1", [evidence])).rows[0]).toEqual({ source_hash: "original-hash", quote: "Inventory" });
    await expect(q.query("UPDATE evidence SET quote='Changed' WHERE id=$1", [evidence])).rejects.toThrow("Immutable mapped evidence");
    await expect(q.query("DELETE FROM interaction_evidence_sources WHERE evidence_id=$1", [evidence])).rejects.toThrow("Immutable history");
    const foreignEvidence=randomUUID();
    await q.query(`INSERT INTO evidence(id,application_id,source_kind,source_id,source_hash,locator,quote)
      VALUES($1,$2,'INTERACTION',$3,'original-hash','{}','Foreign reference')`, [foreignEvidence,other.id,message]);
    expect((await q.query("SELECT * FROM interaction_evidence_sources WHERE evidence_id=$1", [foreignEvidence])).rowCount).toBe(0);
    await expect(q.query(`INSERT INTO interaction_evidence_sources(evidence_id,application_id,kind,borrower_message_id)
      VALUES($1,$2,'DIY_TURN',$3)`, [foreignEvidence,other.id,message])).rejects.toThrow();
  } finally { await q.end(); }
});
