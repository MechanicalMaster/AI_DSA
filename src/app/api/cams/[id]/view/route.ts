import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { visibleCase } from "../../../../../domain/applications/cases";
import { jobConnection } from "../../../../../workflows/document-jobs";
import { objectPath } from "../../../../../adapters/private-storage";
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}) {
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);
 if(!staff)return new Response("Sign in required",{status:401});
 const db=await jobConnection();
 try {
  const cam=(await db.query("SELECT * FROM cams WHERE id=$1",[(await params).id])).rows[0];
  if(!cam||!await visibleCase(staff.id,cam.application_id))return new Response("Unavailable",{status:404});
  const bytes=await readFile(objectPath(cam.object_key));
  if(createHash("sha256").update(bytes).digest("hex")!==cam.sha256)return new Response("Integrity check failed",{status:409});
  return new Response(bytes,{headers:{"Content-Type":"application/pdf","Content-Disposition":`inline; filename="CAM-v${cam.revision}.pdf"`,"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
 }finally{await db.end();}
}
