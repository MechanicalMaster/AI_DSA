import { borrowerAppointments, requestAppointment } from "../../../../../../domain/appointments/service";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { actionError } from "../../../../../../server/action-request";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await context.params;
    const token = await onboardingToken(request,id,false);
    return Response.json({ data:await borrowerAppointments(token,id),requestId }, { headers:privateHeaders });
  } catch (error) { return actionError(error,requestId); }
}

export async function POST(request: Request, context: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await context.params;
    const token = await onboardingToken(request,id);
    const body = await boundedJson(request,4096);
    return Response.json({ data:await requestAppointment(token,id,body),requestId }, { headers:privateHeaders });
  } catch (error) { return actionError(error,requestId); }
}
