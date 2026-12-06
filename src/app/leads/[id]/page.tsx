import { cookies } from "next/headers";
import { notFound,redirect } from "next/navigation";
import { z } from "zod";
import { staffFromTicket } from "../../../server/staff";
import { database } from "../../../server/db";
export default async function Lead({params}:{params:Promise<{id:string}>}) {
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);if(!staff)redirect("/");const id=(await params).id;if(staff.role!=="ADMIN"||!z.uuid().safeParse(id).success)notFound();
 const lead=await database().leads.findFirst({where:{id,tenant_id:staff.tenantId},include:{lead_events:{orderBy:{created_at:"asc"}},lead_import_previews:true}});if(!lead)notFound();
 return <main style={{maxWidth:900,margin:"32px auto",padding:24,fontFamily:"system-ui",lineHeight:1.7}}><a href="/leads">Leads</a><h1>{lead.business_name}</h1>
  <dl>{[["Reference",lead.lead_ref],["Status",lead.status],["Contact",lead.contact_name],["Phone",lead.phone],["Email",lead.email],["City",lead.city],["Category",lead.category]].map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value??"Not supplied"}</dd></div>)}</dl>
  <p>{lead.phone?"A contact value is recorded. No contact consent or dialing permission is implied.":"Not dialable: no phone was supplied."}</p><p>No calls or invitations are initiated by this import flow.</p>
  <h2>Import provenance</h2><p>Worksheet row {lead.source_row} · Uploaded file SHA256 {lead.lead_import_previews.file_hash}</p>
  <h2>Timeline</h2>{lead.lead_events.map(e=><p key={e.id}>{e.type} · {e.created_at.toLocaleString("en-IN",{timeZone:"Asia/Kolkata"})} IST</p>)}
 </main>;
}
