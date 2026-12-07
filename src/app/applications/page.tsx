import { StatusBadge, EmptyState } from "../../components/case-workspace";
import { PageHeader } from "../../components/page-header";
import {
  Card,
  CardHeader,
  CardTitle,
  CardContent,
} from "../../components/ui/card";
import { Button } from "../../components/ui/button";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import { staffFromTicket } from "../../server/staff";
import { database } from "../../server/db";
import { createCase } from "../../domain/applications/cases";
import { WorkflowError } from "../../workflows/transition";

async function create(form: FormData) {
  "use server";
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  let id: string;
  try {
    id = await createCase(staff.id, {
      requestId: String(form.get("requestId")),
      name: String(form.get("name") ?? ""),
    });
  } catch (error) {
    if (error instanceof ZodError) redirect("/applications?error=invalid");
    if (error instanceof WorkflowError) redirect("/applications?error=access");
    throw error;
  }
  revalidatePath("/applications");
  redirect("/applications/" + id);
}

export default async function Cases({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const cases = await database().applications.findMany({
    where: {
      tenant_id: staff.tenantId,
      ...(staff.role === "ADMIN" ? {} : { analyst_id: staff.id }),
    },
    include: { borrowers: true, users: { select: { authSubject: true } } },
    orderBy: { created_at: "desc" },
    take: 100,
  });
  return (
    <main>
      <a href="/">Staff home</a>
      <PageHeader
        title="Applications"
        description={
          staff.role === "ADMIN"
            ? "Manage borrower intake, evidence and credit review in one workspace."
            : "Your assigned borrower applications and current review work."
        }
      />
      <div className="portfolio-summary">
        <div>
          <span>Applications shown</span>
          <strong>{cases.length}</strong>
        </div>
        <div>
          <span>In intake</span>
          <strong>
            {
              cases.filter((c) =>
                ["DRAFT", "ONBOARDING", "COLLECTING"].includes(c.state),
              ).length
            }
          </strong>
        </div>
        <div>
          <span>On hold</span>
          <strong>{cases.filter((c) => c.state === "HOLD").length}</strong>
        </div>
      </div>
      {(await searchParams).error && (
        <p role="alert">
          Case creation failed. Admin access and a business name of up to 160
          characters are required.
        </p>
      )}
      {staff.role === "ADMIN" && (
        <section aria-labelledby="new-case">
          <h2 id="new-case">Create a synthetic case</h2>
          <form action={create}>
            <input type="hidden" name="requestId" value={randomUUID()} />
            <label>
              Business name <input name="name" maxLength={160} required />
            </label>
            <Button>Create case</Button>
          </form>
        </section>
      )}
      <h2>Recent cases</h2>
      {cases.length ? (
        <table tabIndex={0} className="record-table" aria-label="Applications">
          <thead>
            <tr>
              <th>Borrower</th>
              <th>Status</th>
              <th>Assigned analyst</th>
              <th>Created · IST</th>
            </tr>
          </thead>
          <tbody>
            {cases.map((item) => (
              <tr key={item.id}>
                <td>
                  <a className="record-name" href={"/applications/" + item.id}>
                    {item.business_name??item.borrowers.display_name}
                  </a>
                  <span className="record-id">{item.id}</span>
                </td>
                <td>
                  <StatusBadge value={item.state} />
                </td>
                <td>{item.users?.authSubject ?? "Unassigned"}</td>
                <td>
                  {item.created_at.toLocaleDateString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <EmptyState title="No applications are available to this account.">
          New cases and assigned work will appear here.
        </EmptyState>
      )}
    </main>
  );
}
