import { z } from "zod";
import { analystCopilot } from "../../../../../domain/copilot/service";
import { actionError, actionStaff } from "../../../../../server/action-request";
import { privateHeaders } from "../../../../../server/borrower-request";
import { boundedJson } from "../../../../../server/bounded-json";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = crypto.randomUUID();
  try {
    const id = z.uuid().parse((await params).id);
    const actor = await actionStaff(request);
    const data = await analystCopilot(actor.id, id, await boundedJson(request));
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) { return actionError(error, requestId); }
}
