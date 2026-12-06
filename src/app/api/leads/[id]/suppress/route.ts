import { actionStaff, actionError } from "../../../../../server/action-request";
import { suppressLead } from "../../../../../domain/voice/service";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request);
    return Response.json({
      data: await suppressLead(
        staff.id,
        (await params).id,
        await request.json(),
      ),
      requestId,
    });
  } catch (error) {
    return actionError(error, requestId);
  }
}
