import { StatusBadge, EmptyState } from "../../components/case-workspace";
import { PageHeader } from "../../components/page-header";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { staffFromTicket } from "../../server/staff";
import { jobConnection } from "../../workflows/document-jobs";

export default async function Queue() {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const db = await jobConnection();
  try {
    const rows = (
      await db.query(
        `SELECT f.id,f.application_id,f.status,COALESCE(a.business_name,b.display_name) AS display_name FROM credit_findings f
      JOIN applications a ON a.id=f.application_id JOIN borrowers b ON b.id=a.borrower_id
      WHERE a.tenant_id=$1 AND ($2='ADMIN' OR a.analyst_id=$3) AND f.status<>'RESOLVED' ORDER BY f.created_at`,
        [staff.tenantId, staff.role, staff.id],
      )
    ).rows;
    return (
      <main>
        <a href="/">Staff home</a>
        <PageHeader
          title="Analyst query queue"
          description="Outstanding findings on applications visible to your role. Review supporting evidence before resolving a query."
        />
        {rows.length ? (
          <ul>
            {rows.map((r) => (
              <li className="queue-item" key={r.id}>
                <a href={"/applications/" + r.application_id + "/credit"}>
                  {r.display_name}
                </a>{" "}
                <StatusBadge value={r.status} />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="No outstanding material queries.">
            This does not imply credit approval. Open an application to inspect
            its current review state.
          </EmptyState>
        )}
      </main>
    );
  } finally {
    await db.end();
  }
}
