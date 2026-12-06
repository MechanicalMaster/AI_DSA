import { actionStaff, actionError } from "../../../../../server/action-request";
import { adminLead, voiceTurn } from "../../../../../domain/voice/service";
import { transaction } from "../../../../../domain/cam/service";
import { WorkflowError } from "../../../../../workflows/transition";
import { z } from "zod";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request),
      id = z.uuid().parse((await params).id),
      input = z
        .object({ eventId: z.uuid(), text: z.string().min(1).max(2000) })
        .strict()
        .parse(await request.json());
    await transaction(async (db) => {
      const c = (await db.query("SELECT * FROM voice_calls WHERE id=$1", [id]))
        .rows[0];
      if (!c) throw new WorkflowError(404, "Call unavailable.");
      await adminLead(db, staff.id, c.lead_id);
      if (c.mode !== "replay")
        throw new WorkflowError(
          403,
          "Browser-supplied live transcripts are not authoritative.",
        );
    });
    const data = await voiceTurn(id, input.eventId, input.text, "replay");
    return Response.json({ data, requestId });
  } catch (error) {
    return actionError(error, requestId);
  }
}
