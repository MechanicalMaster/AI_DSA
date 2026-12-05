import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { transition } from "../../src/workflows/transition";

test("atomic transition, concurrent duplicate, rollback and ownership", async () => {
 const db = new pg.Client({connectionString:process.env.DATABASE_URL});
 await db.connect();
 try {
 const admin=(await db.query("SELECT * FROM users WHERE role='ADMIN'")).rows[0];
 const analyst=(await db.query("SELECT * FROM users WHERE role='ANALYST'")).rows[0];
 const borrower=randomUUID(), app=randomUUID();
 await db.query("INSERT INTO borrowers(id,tenant_id,display_name) VALUES($1,$2,'Synthetic test')",[borrower,admin.tenant_id]);
 await db.query("INSERT INTO applications(id,tenant_id,borrower_id) VALUES($1,$2,$3)",[app,admin.tenant_id,borrower]);
 const command={actorId:admin.id,applicationId:app,expectedVersion:1,action:"START" as const,idempotencyKey:randomUUID(),correlationId:randomUUID()};
 await expect(transition({...command,actorId:analyst.id})).rejects.toMatchObject({status:404});
 const [first,second]=await Promise.all([transition(command),transition(command)]);
 expect(first.id).toBe(second.id);
 expect((await db.query("SELECT version FROM applications WHERE id=$1",[app])).rows[0].version).toBe(2);
 expect((await db.query("SELECT count(*)::int AS n FROM jobs WHERE event_id=$1",[first.id])).rows[0].n).toBe(1);
 await expect(transition({...command,idempotencyKey:randomUUID()})).rejects.toMatchObject({status:409});
 await db.query("ALTER TABLE jobs ADD CONSTRAINT test_reject_job CHECK(type <> 'application.transitioned') NOT VALID");
 try {
 await expect(transition({...command,action:"COLLECT",expectedVersion:2,idempotencyKey:randomUUID()})).rejects.toThrow();
 } finally { await db.query("ALTER TABLE jobs DROP CONSTRAINT test_reject_job"); }
 expect((await db.query("SELECT state,version FROM applications WHERE id=$1",[app])).rows[0]).toEqual({state:"ONBOARDING",version:2});
 expect((await db.query("SELECT count(*)::int AS n FROM workflow_events WHERE application_id=$1",[app])).rows[0].n).toBe(1);
 } finally { await db.end(); }
});
