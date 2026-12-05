import { randomUUID } from "node:crypto";
import pg from "pg";
import { z } from "zod";
import { replayConfig } from "../server/config";

const input = z.object({
  actorId: z.uuid(), applicationId: z.uuid(), expectedVersion: z.number().int().positive(),
  action: z.enum(["START", "COLLECT", "HOLD", "REJECT", "REOPEN"]),
  idempotencyKey: z.string().min(1).max(200), correlationId: z.uuid(),
}).strict();

export class WorkflowError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// Further progress requires document and approval prerequisites owned by later tasks.
export async function transition(raw: z.input<typeof input>) {
  const command = input.parse(raw);
  const db = new pg.Client({ connectionString: replayConfig().DATABASE_URL });
  await db.connect();
  try {
    await db.query("BEGIN");
    const actor = (await db.query("SELECT * FROM users WHERE id=$1 AND active FOR SHARE", [command.actorId])).rows[0];
    if (!actor) throw new WorkflowError(401, "Active staff required");
    const app = (await db.query("SELECT * FROM applications WHERE id=$1 FOR UPDATE", [command.applicationId])).rows[0];
    if (!app || app.tenant_id !== actor.tenant_id ||
      (actor.role !== "ADMIN" && app.analyst_id !== actor.id)) throw new WorkflowError(404, "Case unavailable");
    const previous = (await db.query("SELECT * FROM workflow_events WHERE idempotency_key=$1", [command.idempotencyKey])).rows[0];
    if (previous) {
      if (previous.application_id !== app.id || previous.actor_id !== actor.id ||
        previous.payload.action !== command.action || previous.payload.expectedVersion !== command.expectedVersion)
        throw new WorkflowError(409, "Idempotency key already used");
      await db.query("COMMIT");
      return previous;
    }
    if (app.version !== command.expectedVersion) throw new WorkflowError(409, "Stale version");
    let target: string;
    if (command.action === "START" && app.state === "DRAFT") target = "ONBOARDING";
    else if (command.action === "COLLECT" && app.state === "ONBOARDING") target = "COLLECTING";
    else if (command.action === "REOPEN" && actor.role === "ANALYST" && ["HOLD","REJECTED"].includes(app.state)) target = "CREDIT_REVIEW";
    else if (["HOLD","REJECT"].includes(command.action) && actor.role === "ANALYST" &&
      !["HOLD","REJECTED","SUBMITTED"].includes(app.state)) target = command.action === "HOLD" ? "HOLD" : "REJECTED";
    else throw new WorkflowError(422, "Transition prerequisites unavailable");
    const payload = { schemaVersion: 1, action: command.action, expectedVersion: app.version, from: app.state, to: target };
    await db.query("UPDATE applications SET state=$1,version=version+1,updated_at=now() WHERE id=$2", [target,app.id]);
    const event = (await db.query(
      "INSERT INTO workflow_events(id,application_id,actor_id,type,correlation_id,payload,idempotency_key) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *",
      [randomUUID(),app.id,actor.id,"application.transitioned",command.correlationId,payload,command.idempotencyKey])).rows[0];
    await db.query("INSERT INTO jobs(id,event_id,type,payload,idempotency_key) VALUES($1,$2,$3,$4,$5)",
      [randomUUID(),event.id,"application.transitioned", { schemaVersion:1, applicationId:app.id, version:app.version+1 },command.idempotencyKey]);
    await db.query("COMMIT");
    return event;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally { await db.end(); }
}
