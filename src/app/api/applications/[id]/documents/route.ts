import { borrowerSession } from "../../../../../domain/borrower/service";
import { replayConfig } from "../../../../../server/config";
import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { visibleCase } from "../../../../../domain/applications/cases";
import { uploadPdf } from "../../../../../domain/documents/upload";
import { WorkflowError } from "../../../../../workflows/transition";

export const runtime = "nodejs";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = crypto.randomUUID();
  try {
    const staff = await staffFromTicket((await cookies()).get("staff")?.value);
    const borrowerToken=(await cookies()).get("borrower")?.value;
    const borrower=!staff?await borrowerSession(borrowerToken):null;
    if(!staff&&!borrower)throw new WorkflowError(401,"Sign in required.");
    if (request.headers.get("origin") !== new URL(replayConfig().APP_BASE_URL).origin) throw new WorkflowError(403, "Same-origin upload required.");
    const { id } = await params;
    if (staff?!await visibleCase(staff.id,id):borrower?.applicationId!==id) throw new WorkflowError(404, "Case unavailable.");
    const reader = request.body?.getReader();
    if (!reader) throw new WorkflowError(400, "PDF required.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.length;
      if (size > 20*1024*1024 + 65536) { await reader.cancel(); throw new WorkflowError(400,"Upload a PDF of up to 20 MB."); }
      chunks.push(chunk.value);
    }
    const body = Buffer.concat(chunks);
    let form: FormData;
    try { form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData(); }
    catch { throw new WorkflowError(400,"Invalid multipart upload."); }
    const file = form.get("file");
    if (!(file instanceof File)) throw new WorkflowError(400,"PDF required.");
    const replacement = form.get("replaces_id");
    const data = await uploadPdf(staff?.id??null,id,file,request.headers.get("idempotency-key") ?? "",
      typeof replacement === "string" && replacement ? replacement : undefined,borrowerToken);
    return Response.json({ data, requestId }, { status: data.duplicate ? 200 : 201 });
  } catch (error) {
    const known = error instanceof WorkflowError;
    return Response.json({ error: { code: known ? "UPLOAD_BLOCKED" : "UPLOAD_FAILED",
      message: known ? error.message : "Upload failed. Please retry." }, requestId }, { status: known ? error.status : 500 });
  }
}
