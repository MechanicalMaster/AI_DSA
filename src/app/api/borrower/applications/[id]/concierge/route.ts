import { z } from "zod";
import { readBorrowerProfile } from "../../../../../../domain/borrower-profile/service";
import { answerConcierge } from "../../../../../../domain/intelligence/concierge";
import { actionError } from "../../../../../../server/action-request";
import { onboardingToken } from "../../../../../../server/onboarding-request";
import { privateHeaders } from "../../../../../../server/borrower-request";
import { boundedJson } from "../../../../../../server/bounded-json";
import { WorkflowError } from "../../../../../../workflows/transition";

const message = z.object({ prompt: z.string().trim().min(1).max(240) }).strict();

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = crypto.randomUUID();
  try {
    const { id } = await params;
    const token = await onboardingToken(request, id);
    const { prompt } = message.parse(await boundedJson(request));
    const current = await readBorrowerProfile(token, id);
    if (!current.readiness) throw new WorkflowError(404, "Application concierge unavailable.");
    const data = await answerConcierge(prompt, current.readiness);
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) {
    return actionError(error, requestId);
  }
}
