import { realtimeAction, realtimeBorrowerEnabled, realtimeStatus } from "../../../../../../domain/borrower-voice/session";
import { actionError } from "../../../../../../server/action-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { WorkflowError } from "../../../../../../workflows/transition";

export const runtime = "nodejs";
type Context = { params: Promise<{ id: string }> };

async function respond(request: Request, params: Context["params"], write: boolean) {
  const requestId = crypto.randomUUID();
  try {
    if (!realtimeBorrowerEnabled()) throw new WorkflowError(404, "Realtime voice is unavailable.");
    const { id } = await params;
    const token = await onboardingToken(request, id, write);
    const key = request.headers.get("X-Borrower-Voice");
    const data = write ? await realtimeAction(id, token, key, await boundedJson(request, 130_000))
      : await realtimeStatus(id, token, key);
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}

export const GET = (request: Request, { params }: Context) => respond(request, params, false);
export const POST = (request: Request, { params }: Context) => respond(request, params, true);
