import { randomUUID } from "node:crypto";
import { z } from "zod";
import type pg from "pg";
import { transaction, event } from "../cam/service";
import { digest } from "../cam/context";
import { lockedBorrower } from "../onboarding/service";
import { caseReadinessIn } from "../intelligence/readiness";
import { release02Features } from "../release02/features";
import { indiaToIso } from "../meetings/time";
import { WorkflowError } from "../../workflows/transition";

const request = z.object({
  requestId: z.uuid(), kind: z.enum(["VISIT", "CALLBACK"]),
  preferred: z.string().max(16), note: z.string().trim().min(10).max(2000),
}).strict();
const commandBase = { requestId: z.uuid(), id: z.uuid(), version: z.number().int().positive() };
const command = z.discriminatedUnion("action", [
  z.object({ ...commandBase, action: z.literal("SCHEDULE"), assignee: z.uuid(),
    start: z.string().max(16), end: z.string().max(16) }).strict(),
  z.object({ ...commandBase, action: z.enum(["START", "COMPLETE", "CANCEL", "NOTE"]),
    note: z.string().trim().min(10).max(2000) }).strict(),
]);

function enabled() {
  if (!release02Features().FIELD_COPILOT) throw new WorkflowError(404, "Appointments unavailable.");
}

function inIndiaTime(value: string) {
  try { return indiaToIso(value); }
  catch { throw new WorkflowError(422, "Choose a valid date and time in IST."); }
}

async function prior(db: pg.Client, id: string, key: string, actorId: string | null, input: unknown) {
  const row = (await db.query(
    "SELECT actor_id,payload FROM workflow_events WHERE application_id=$1 AND idempotency_key=$2", [id, key],
  )).rows[0];
  if (row && (row.actor_id !== actorId || row.payload.commandHash !== digest(input)))
    throw new WorkflowError(409, "Request key reused.");
  return row?.payload.appointmentId as string | undefined;
}

export async function requestAppointment(token: string, id: string, raw: unknown) {
  enabled();
  const input = request.parse(raw);
  const preferred = inIndiaTime(input.preferred);
  return transaction(async db => {
    const { app, session } = await lockedBorrower(db, token, id, false);
    const key = `appointment-request/${id}/${input.requestId}`;
    const previous = await prior(db, id, key, null, input);
    if (previous) return { id: previous };
    if (Date.parse(preferred) <= Date.now()) throw new WorkflowError(422, "Choose a future time.");
    const open = await db.query(
      "SELECT id FROM field_appointments WHERE application_id=$1 AND status IN ('REQUESTED','SCHEDULED','IN_PROGRESS')", [id],
    );
    if (open.rowCount) throw new WorkflowError(409, "You already have an open appointment.");
    const appointmentId = randomUUID();
    await db.query(`INSERT INTO field_appointments(id,application_id,tenant_id,borrower_session_id,kind,preferred_at,borrower_note)
      VALUES($1,$2,$3,$4,$5,$6,$7)`, [appointmentId,id,app.tenant_id,session.id,input.kind,preferred,input.note]);
    await event(db,id,null,"appointment.requested",key,{
      schemaVersion:1, actorType:"BORROWER", appointmentId, commandHash:digest(input),
    });
    return { id: appointmentId };
  });
}

export async function borrowerAppointments(token: string, id: string) {
  enabled();
  return transaction(async db => {
    await lockedBorrower(db, token, id, false);
    return (await db.query(`SELECT id,kind,status,preferred_at,starts_at,ends_at FROM field_appointments
      WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT 10`, [id])).rows;
  });
}

async function staffIn(db: pg.Client, id: string) {
  const staff = (await db.query(
    "SELECT id,tenant_id,role FROM users WHERE id=$1 AND active AND role IN ('ADMIN','FIELD_EXECUTIVE')", [id],
  )).rows[0];
  if (!staff) throw new WorkflowError(403, "Appointment access required.");
  return staff;
}

export async function staffAppointments(actorId: string) {
  enabled();
  return transaction(async db => {
    const actor = await staffIn(db, actorId);
    const rows = (await db.query(`SELECT v.id,v.application_id,v.kind,v.status,v.version,v.assignee_id,v.preferred_at,v.starts_at,v.ends_at,
      (SELECT c.granted FROM release_consent_events c WHERE c.application_id=v.application_id
        AND c.scope='DIY' AND c.purpose='RECORD' ORDER BY c.sequence DESC LIMIT 1) AS prior_diy_voice,
      v.borrower_note,
      (SELECT jsonb_object_agg(f.key,f.value) FROM
        (SELECT DISTINCT ON(key) key,value_json->>'value' AS value,status FROM facts
         WHERE application_id=v.application_id AND period='CURRENT' AND origin='DECLARED'
          AND key IN ('funding_purpose','requested_amount','category')
         ORDER BY key,created_at DESC,id DESC) f WHERE f.status<>'CONFLICTED') AS briefing,
      (SELECT count(*)::int FROM documents d WHERE d.application_id=v.application_id
        AND d.status='READY' AND d.extraction_status='PARSED' AND d.type<>'COMPOSITE'
        AND NOT EXISTS(SELECT 1 FROM documents newer WHERE newer.replaces_id IN (d.id,d.parent_id))) AS processed_documents,
      (SELECT jsonb_agg(jsonb_build_object('id',w.id,'body',w.payload->>'note','at',w.occurred_at) ORDER BY w.occurred_at,w.id)
        FROM workflow_events w WHERE w.application_id=v.application_id AND w.payload->>'appointmentId'=v.id::text
        AND w.type IN ('appointment.start','appointment.note','appointment.complete','appointment.cancel')) AS notes,
      COALESCE(a.business_name,b.display_name) AS business
      FROM field_appointments v JOIN applications a ON a.id=v.application_id
      JOIN borrowers b ON b.id=a.borrower_id
      WHERE v.tenant_id=$1 AND ($2='ADMIN' OR v.assignee_id=$3)
      ORDER BY (v.status IN ('REQUESTED','SCHEDULED','IN_PROGRESS')) DESC, v.preferred_at,v.id LIMIT 100`,
      [actor.tenant_id,actor.role,actorId])).rows;
    const staff = actor.role === "ADMIN" ? (await db.query(
      "SELECT id,auth_subject AS name FROM users WHERE tenant_id=$1 AND role='FIELD_EXECUTIVE' AND active ORDER BY auth_subject",
      [actor.tenant_id],
    )).rows : [];
    if (release02Features().INTELLIGENCE_02A) {
      const readinessByCase = new Map<string, Awaited<ReturnType<typeof caseReadinessIn>>>();
      for (const visit of rows) {
        if (!["SCHEDULED","IN_PROGRESS"].includes(visit.status)) continue;
        if (!readinessByCase.has(visit.application_id)) {
          readinessByCase.set(visit.application_id, await caseReadinessIn(db, visit.application_id));
        }
        visit.readiness = readinessByCase.get(visit.application_id);
      }
    }
    return { rows, staff, role: actor.role as "ADMIN" | "FIELD_EXECUTIVE" };
  });
}

export async function changeAppointment(actorId: string, raw: unknown) {
  enabled();
  const input = command.parse(raw);
  return transaction(async db => {
    const actor = await staffIn(db, actorId);
    const row = (await db.query(`SELECT * FROM field_appointments
      WHERE id=$1 AND tenant_id=$2 AND ($3='ADMIN' OR assignee_id=$4) FOR UPDATE`,
      [input.id,actor.tenant_id,actor.role,actorId])).rows[0];
    if (!row) throw new WorkflowError(404, "Appointment unavailable.");
    const id = row.application_id;
    const key = `appointment-command/${row.id}/${input.requestId}`;
    const previous = await prior(db,id,key,actorId,input);
    if (previous) return { id: previous };
    if (row.version !== input.version) throw new WorkflowError(409, "Appointment changed. Refresh and try again.");

    if (input.action === "SCHEDULE") {
      if (actor.role !== "ADMIN") throw new WorkflowError(403, "Admin access required.");
      if (!["REQUESTED","SCHEDULED"].includes(row.status)) throw new WorkflowError(422, "This appointment cannot be scheduled.");
      const start = inIndiaTime(input.start), end = inIndiaTime(input.end);
      if (Date.parse(start) <= Date.now() || Date.parse(end) <= Date.parse(start)
        || Date.parse(end)-Date.parse(start) > 8*3600000)
        throw new WorkflowError(422, "Choose a future slot of up to eight hours.");
      // A row lock serializes bookings for the same executive across applications.
      const assignee = await db.query(`SELECT id FROM users
        WHERE id=$1 AND tenant_id=$2 AND active AND role='FIELD_EXECUTIVE' FOR UPDATE`, [input.assignee,actor.tenant_id]);
      if (!assignee.rowCount) throw new WorkflowError(404,"Field executive unavailable.");
      const overlap = await db.query(`SELECT id FROM field_appointments
        WHERE assignee_id=$1 AND id<>$2 AND status IN ('SCHEDULED','IN_PROGRESS')
        AND starts_at<$4 AND ends_at>$3`, [input.assignee,row.id,start,end]);
      if (overlap.rowCount) throw new WorkflowError(409,"This executive already has an overlapping appointment.");
      await db.query(`UPDATE field_appointments SET status='SCHEDULED',assignee_id=$2,starts_at=$3,ends_at=$4
        WHERE id=$1`, [row.id,input.assignee,start,end]);
    } else {
      const admin = actor.role === "ADMIN";
      if (admin !== (input.action === "CANCEL")) throw new WorkflowError(403,"This action is unavailable to your role.");
      const allowed = {
        START: row.status === "SCHEDULED",
        NOTE: row.status === "IN_PROGRESS",
        COMPLETE: row.status === "IN_PROGRESS",
        CANCEL: ["REQUESTED","SCHEDULED","IN_PROGRESS"].includes(row.status),
      };
      if (!allowed[input.action]) throw new WorkflowError(422,"This appointment cannot make that transition.");
      if (input.action !== "NOTE") {
        const status = { START:"IN_PROGRESS", COMPLETE:"COMPLETED", CANCEL:"CANCELLED" }[input.action];
        await db.query("UPDATE field_appointments SET status=$2 WHERE id=$1",[row.id,status]);
      }
    }
    await db.query("UPDATE field_appointments SET version=version+1,updated_at=now() WHERE id=$1",[row.id]);
    await event(db,id,actorId,"appointment."+input.action.toLowerCase(),key,{
      schemaVersion:1, appointmentId:row.id, commandHash:digest(input),
      ...("note" in input ? { note:input.note } : {}),
    });
    return { id:row.id };
  });
}
