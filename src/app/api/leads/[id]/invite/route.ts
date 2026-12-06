import { actionStaff, actionError } from "../../../../../server/action-request";
import { adminLead, inviteFromCall } from "../../../../../domain/voice/service";
import { transaction } from "../../../../../domain/cam/service";
import { z } from "zod";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request),
      id = (await params).id,
      { callId } = z
        .object({ callId: z.uuid(), requestId: z.uuid().optional() })
        .strict()
        .parse(await request.json());
    await transaction(async (db) => {
      await adminLead(db, staff.id, id);
      const row = (
        await db.query("SELECT lead_id FROM voice_calls WHERE id=$1", [callId])
      ).rows[0];
      if (row?.lead_id !== id) throw new Error("Call does not belong to lead");
    });
    const data = await inviteFromCall(staff.id, callId);
    return Response.json({ data, requestId });
  } catch (error) {
    return actionError(error, requestId);
  }
}
