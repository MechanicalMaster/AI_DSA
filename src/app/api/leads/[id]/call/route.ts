import { actionStaff, actionError } from "../../../../../server/action-request";
import { startCall } from "../../../../../domain/voice/service";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request);
    const data = await startCall(
      staff.id,
      (await params).id,
      await request.json(),
    );
    return Response.json(
      { data, requestId },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return actionError(error, requestId);
  }
}
