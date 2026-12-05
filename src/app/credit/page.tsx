import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket } from "../../server/staff";
import { jobConnection } from "../../workflows/document-jobs";

export default async function Queue() {
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  const db=await jobConnection();
  try {
    const rows=(await db.query(`SELECT f.id,f.application_id,f.status,b.display_name FROM credit_findings f
      JOIN applications a ON a.id=f.application_id JOIN borrowers b ON b.id=a.borrower_id
      WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) AND f.status<>'RESOLVED' ORDER BY f.created_at`,[staff.tenantId,staff.role,staff.id])).rows;
    return <main><a href="/">Staff home</a><h1>Analyst query queue</h1>
      {rows.length?<ul>{rows.map(r=><li key={r.id}><a href={"/applications/"+r.application_id+"/credit"}>{r.display_name}</a> · {r.status}</li>)}</ul>:<p>No outstanding material queries.</p>}</main>;
  } finally {await db.end();}
}
