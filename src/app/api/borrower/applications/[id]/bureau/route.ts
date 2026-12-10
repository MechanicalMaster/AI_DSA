import { borrowerBureau, changeBureauConsent } from "../../../../../../domain/bureau/service";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { onboardingToken } from "../../../../../../server/onboarding-request";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id, false);
    return Response.json({ data: await borrowerBureau(token, id), requestId }, { headers: privateHeaders });
  } catch (error) { return actionError(error, requestId); }
}

export async function POST(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id);
    return Response.json({ data: await changeBureauConsent(token, id, await boundedJson(request)), requestId },
      { headers: privateHeaders });
  } catch (error) { return actionError(error, requestId); }
}
