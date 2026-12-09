import { changeFundingConversation, fundingConversation } from "../../../../../../domain/borrower-profile/funding-conversation";
import { actionError } from "../../../../../../server/action-request";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { boundedJson } from "../../../../../../server/bounded-json";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id, false);
    return Response.json({ data: await fundingConversation(token, id), requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}

export async function POST(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id);
    const data = await changeFundingConversation(token, id, await boundedJson(request, 4096));
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}
