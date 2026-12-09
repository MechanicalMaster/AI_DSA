import { deferRequirement, readBorrowerProfile } from "../../../../../../domain/borrower-profile/service";
import { release02Features } from "../../../../../../domain/release02/features";
import { actionError } from "../../../../../../server/action-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { WorkflowError } from "../../../../../../workflows/transition";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    if (!release02Features().INTELLIGENCE_02A) throw new WorkflowError(404, "Readiness unavailable.");
    const { id } = await params;
    const token = await onboardingToken(request, id, false);
    const { readiness, version } = await readBorrowerProfile(token, id);
    return Response.json({ data: { readiness, version }, requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}

export async function POST(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id);
    const data = await deferRequirement(token, id, await boundedJson(request));
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}
