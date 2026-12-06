import { actionStaff, actionError } from "../../../../../server/action-request";
import { endCall } from "../../../../../domain/voice/service";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request);
    await endCall(staff.id, (await params).id);
    return Response.json({ data: { ended: true }, requestId });
  } catch (error) {
    return actionError(error, requestId);
  }
}
