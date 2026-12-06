import { StatusBadge, EmptyState } from "../../components/case-workspace";
import { PageHeader } from "../../components/page-header";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../server/staff";
import { database } from "../../server/db";
import { ImportLeads } from "./import";
export default async function Leads() {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  if (staff.role !== "ADMIN") notFound();
  const leads = await database().leads.findMany({
    where: { tenant_id: staff.tenantId },
    orderBy: { created_at: "desc" },
    take: 200,
  });
  return (
    <main className="leads-workspace">
      <a href="/">Staff home</a>
      <PageHeader
        title="Lead import and review"
        description="Review contact completeness and import provenance before any further action."
      />
      <p>
        Synthetic test data only. Import does not dial, invite or create an
        application.
      </p>
      <ImportLeads />
      <h2>
        Imported leads <span className="count-label">{leads.length} shown</span>
      </h2>
      {leads.length ? (
        <table
          tabIndex={0}
          className="record-table"
          aria-label="Imported leads"
        >
          <thead>
            <tr>
              <th>Business / reference</th>
              <th>Contact readiness</th>
              <th>Status</th>
              <th>Imported · IST</th>
            </tr>
          </thead>
          <tbody>
            {leads.map((l) => (
              <tr key={l.id}>
                <td>
                  <a className="record-name" href={"/leads/" + l.id}>
                    {l.business_name}
                  </a>
                  <span className="record-id">{l.lead_ref}</span>
                </td>
                <td>
                  {l.phone
                    ? "Contact captured; outreach is not enabled"
                    : "Not dialable: blank phone"}
                </td>
                <td>
                  <StatusBadge value={l.status} />
                </td>
                <td>
                  {l.created_at.toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No leads imported.">
          Preview a synthetic workbook before committing valid rows.
        </EmptyState>
      )}
    </main>
  );
}
