import { requestCam } from "../../../../domain/cam/service";
import { jobConnection } from "../../../../workflows/document-jobs";
import { WorkflowError } from "../../../../workflows/transition";
import { actionStaff,actionError } from "../../../../server/action-request";
export async function PATCH(request:Request,{params}:{params:Promise<{id:string}>}) {
 const requestId=crypto.randomUUID();const db=await jobConnection();
 try {
  const staff=await actionStaff(request),id=(await params).id;
  const cam=(await db.query("SELECT application_id FROM cams WHERE id=$1",[id])).rows[0];
  if(!cam)throw new WorkflowError(404,"CAM unavailable.");
  const body=await request.json();const data=await requestCam(staff.id,cam.application_id,{...body,sourceCamId:id});
  return Response.json({data,requestId});
 }catch(error){return actionError(error,requestId);}finally{await db.end();}
}
