import { randomUUID } from "node:crypto";
import { z } from "zod";
import { database } from "../../server/db";
import { WorkflowError } from "../../workflows/transition";

const creation = z.object({
  requestId: z.uuid(),
  name: z.string().trim().min(1).max(160),
}).strict();

export async function createCase(actorId: string, raw: z.input<typeof creation>) {
  const input = creation.parse(raw);
  return database().$transaction(async tx => {
    const actors = await tx.$queryRaw<{ id: string; tenant_id: string; role: string }[]> `
      SELECT id,tenant_id,role FROM users WHERE id=${actorId}::uuid AND active FOR SHARE`;
    const actor = actors[0];
    if (!actor) throw new WorkflowError(401, "Sign in again.");
    if (actor.role !== "ADMIN") throw new WorkflowError(403, "Admin access required.");
    const key = "manual-case/" + input.requestId;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text`;
    const previous = await tx.workflow_events.findUnique({ where: { idempotency_key: key } });
    if (previous) {
      const payload = previous.payload as { name: string };
      if (previous.actor_id !== actor.id || payload.name !== input.name)
        throw new WorkflowError(409, "This creation request has already been used.");
      return previous.application_id;
    }
    const borrowerId = randomUUID();
    const id = randomUUID();
    await tx.borrowers.create({ data: { id: borrowerId, tenant_id: actor.tenant_id, display_name: input.name } });
    await tx.applications.create({ data: { id, tenant_id: actor.tenant_id, borrower_id: borrowerId } });
    const eventId = randomUUID();
    await tx.workflow_events.create({
      data: { id: eventId, application_id: id, actor_id: actor.id, type: "application.created",
        correlation_id: input.requestId, idempotency_key: key,
        payload: { schemaVersion: 1, name: input.name, state: "DRAFT", origin: "MANUAL" } },
    });
    await tx.jobs.create({ data: { id: randomUUID(), event_id: eventId,
      type: "application.created", idempotency_key: key,
      payload: { schemaVersion: 1, applicationId: id, version: 1 } } });
    return id;
  });
}

export async function visibleCase(actorId: string, id: string) {
  if (!z.uuid().safeParse(id).success) return null;
  const actor = await database().user.findFirst({ where: { id: actorId, active: true } });
  if (!actor || !["ADMIN", "ANALYST"].includes(actor.role)) return null;
  const app=await database().applications.findFirst({
    where: { id, tenant_id: actor.tenantId,
      ...(actor.role === "ADMIN" ? {} : { analyst_id: actor.id }) },
    include: { borrowers: true, users: { select: { authSubject: true } },
      workflow_events: { orderBy: [{ occurred_at: "asc" }, { id: "asc" }] } },
  });
  return app?{...app,borrowers:{...app.borrowers,display_name:app.business_name??app.borrowers.display_name}}:null;
}
