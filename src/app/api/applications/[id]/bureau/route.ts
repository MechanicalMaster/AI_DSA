import { reviewMockBureau } from "../../../../../domain/bureau/review";
import { cookies } from "next/headers";
import { renderBureauPdf } from "../../../../../domain/bureau/pdf";
import { staffFromTicket } from "../../../../../server/staff";
import { WorkflowError } from "../../../../../workflows/transition";
import { z } from "zod";
import { cancelMockBureau, requestMockBureau, staffBureau } from "../../../../../domain/bureau/service";
import { actionError, actionStaff } from "../../../../../server/action-request";
import { privateHeaders } from "../../../../../server/borrower-request";
import { boundedJson } from "../../../../../server/bounded-json";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const id = z.uuid().parse((await params).id);
    const actor = await actionStaff(request);
    const { action, ...body } = await boundedJson(request);
    if (!["STATUS", "REQUEST", "CANCEL", "REVIEW", "LINK"].includes(action)) throw new WorkflowError(400, "Invalid bureau action.");
    const data = action === "CANCEL"
      ? await cancelMockBureau(actor.id, id, body.requestId)
      : action === "REQUEST" ? await requestMockBureau(actor.id, id, body)
      : action === "STATUS" ? await staffBureau(actor.id, id)
      : await reviewMockBureau(actor.id, id, { action, ...body });
    return Response.json({ data, requestId }, { headers: privateHeaders });
  } catch (error) { return actionError(error, requestId); }
}

export async function GET(request: Request, { params }: Context) {
  const requestId = crypto.randomUUID();
  try {
    const actor = await staffFromTicket((await cookies()).get("staff")?.value);
    if (!actor) throw new WorkflowError(401, "Sign in required.");
    const id = z.uuid().parse((await params).id);
    const reportId = z.uuid().parse(new URL(request.url).searchParams.get("report"));
    const subject = (await staffBureau(actor.id, id)).subjects.find(item => item.reportId === reportId);
    if (!subject?.report) throw new WorkflowError(404, "Current authorized report unavailable.");
    const bytes = await renderBureauPdf(subject.report);
    const current = (await staffBureau(actor.id, id)).subjects.find(item => item.reportId === reportId);
    if (!current?.report || current.consentId !== subject.consentId) throw new WorkflowError(409, "Bureau permission changed.");
    return new Response(bytes, { headers: { ...privateHeaders, "Content-Type": "application/pdf",
      "Content-Disposition": 'attachment; filename="synthetic-bureau.pdf"' } });
  } catch (error) { return actionError(error, requestId); }
}
