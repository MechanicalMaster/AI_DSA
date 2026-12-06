import { cookies } from "next/headers";
import { notFound,redirect } from "next/navigation";
import { staffFromTicket } from "../../server/staff";
import { database } from "../../server/db";
import { ImportLeads } from "./import";
export default async function Leads() {
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);if(!staff)redirect("/");if(staff.role!=="ADMIN")notFound();
 const leads=await database().leads.findMany({where:{tenant_id:staff.tenantId},orderBy:{created_at:"desc"},take:200});
 return <main style={{maxWidth:1300,margin:"32px auto",padding:24,fontFamily:"system-ui",lineHeight:1.6}}>
  <a href="/">Staff home</a><h1>Lead import and review</h1><p>Synthetic test data only. Import does not dial, invite or create an application.</p><ImportLeads/>
  <h2>Imported leads</h2>{leads.length?<ul>{leads.map(l=><li key={l.id}><a href={"/leads/"+l.id}>{l.business_name}</a> · {l.lead_ref} · {l.status} · {l.phone?"Contact captured; outreach is not enabled":"Not dialable: blank phone"}</li>)}</ul>:<p>No leads imported.</p>}
 </main>;
}
