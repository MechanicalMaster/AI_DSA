import { actionStaff, actionError } from "../../../../../server/action-request";
import { connectCall } from "../../../../../domain/voice/service";
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await actionStaff(request);
    if (Number(request.headers.get("content-length")) > 131072)
      return new Response(null, { status: 413 });
    const data = await connectCall(
      staff.id,
      (await params).id,
      await request.text(),
    );
    return Response.json(
      { data, requestId },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return actionError(error, requestId);
  }
}
