import { actionStaff,actionError } from "../../../../../server/action-request";
import { previewLeads } from "../../../../../domain/leads/service";
import { WorkflowError } from "../../../../../workflows/transition";
export async function POST(request:Request) {
 const requestId=crypto.randomUUID();
 try {
  const staff=await actionStaff(request);if(staff.role!=="ADMIN")throw new WorkflowError(403,"Admin access required.");
  const reader=request.body?.getReader();if(!reader)throw new WorkflowError(400,"Workbook required.");const chunks:Uint8Array[]=[];let size=0;
  for(;;){const part=await reader.read();if(part.done)break;size+=part.value.length;if(size>2*1024*1024+65536){await reader.cancel();throw new WorkflowError(400,"Workbook exceeds 2 MB.");}chunks.push(part.value);}
  const form=await new Response(Buffer.concat(chunks),{headers:{"Content-Type":request.headers.get("content-type")??""}}).formData(),file=form.get("file");
  if(!(file instanceof File))throw new WorkflowError(400,"Workbook required.");const data=await previewLeads(staff.id,file);return Response.json({data,requestId},{headers:{"Cache-Control":"private, no-store"}});
 }catch(error){return actionError(error,requestId);}
}
