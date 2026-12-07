import {uploadRequestId,uploadFailure,recordUploadFailure} from "../../../../../server/upload-diagnostics";
import { borrowerSession } from "../../../../../domain/borrower/service";
import { replayConfig } from "../../../../../server/config";
import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { visibleCase } from "../../../../../domain/applications/cases";
import { uploadPdf } from "../../../../../domain/documents/upload";
import { WorkflowError } from "../../../../../workflows/transition";

export const runtime = "nodejs";
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = uploadRequestId(request.headers.get("x-request-id"));
  let stage="AUTHENTICATION",tenantId:string|undefined;
  try {
    const staff = await staffFromTicket((await cookies()).get("staff")?.value);
    tenantId=staff?.tenantId;
    const borrowerToken=(await cookies()).get("borrower")?.value;
    const borrower=!staff?await borrowerSession(borrowerToken):null;
    if(!staff&&!borrower)throw new WorkflowError(401,"Sign in required.");
    stage="ORIGIN";
    if (request.headers.get("origin") !== new URL(replayConfig().APP_BASE_URL).origin) throw new WorkflowError(403, "Same-origin upload required.");
    stage="CASE_ACCESS";
    const { id } = await params;
    if (staff?!await visibleCase(staff.id,id):borrower?.applicationId!==id) throw new WorkflowError(404, "Case unavailable.");
    stage="READ_BODY";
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
    stage="PARSE_MULTIPART";
    let form: FormData;
    try { form = await new Response(body, { headers: { "Content-Type": request.headers.get("content-type") ?? "" } }).formData(); }
    catch { throw new WorkflowError(400,"Invalid multipart upload."); }
    stage="VALIDATE_FILE";
    const file = form.get("file");
    if (!(file instanceof File)) throw new WorkflowError(400,"PDF required.");
    const replacement = form.get("replaces_id");
    stage="PERSIST_DOCUMENT";
    const data = await uploadPdf(staff?.id??null,id,file,request.headers.get("idempotency-key") ?? "",
      typeof replacement === "string" && replacement ? replacement : undefined,borrowerToken,typeof form.get("documentType")==="string"?String(form.get("documentType")):undefined);
    return Response.json({ data, requestId }, { status: data.duplicate ? 200 : 201 });
  } catch (error) {
    const known = error instanceof WorkflowError;
    const failure=uploadFailure(error),status=known?error.status:500;
    await recordUploadFailure({time:new Date().toISOString(),event:"document.upload_failed",requestId,status,stage,
      errorType:failure.errorType,errorCode:known?"UPLOAD_BLOCKED":failure.errorCode,causeCode:failure.causeCode,trace:failure.trace,tenantId});
    return Response.json({error:{code:known?"UPLOAD_BLOCKED":"UPLOAD_FAILED",
      message:known?error.message:failure.message,...(!known?{details:{diagnosticCode:failure.errorCode,stage}}:{})},requestId},{status,headers:{"X-Request-ID":requestId,"Cache-Control":"private, no-store"}});
  }
}
