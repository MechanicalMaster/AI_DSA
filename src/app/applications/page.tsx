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
    id = await createCase(staff.id, { requestId: String(form.get("requestId")), name: String(form.get("name") ?? "") });
  } catch (error) {
    if (error instanceof ZodError) redirect("/applications?error=invalid");
    if (error instanceof WorkflowError) redirect("/applications?error=access");
    throw error;
  }
  revalidatePath("/applications");
  redirect("/applications/" + id);
}

export default async function Cases({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const cases = await database().applications.findMany({
    where: { tenant_id: staff.tenantId, ...(staff.role === "ADMIN" ? {} : { analyst_id: staff.id }) },
    include: { borrowers: true }, orderBy: { created_at: "desc" }, take: 100,
  });
  return <main>
    <a href="/">Staff home</a>
    <h1>Applications</h1>
    {(await searchParams).error && <p role="alert">Case creation failed. Admin access and a business name of up to 160 characters are required.</p>}
    {staff.role === "ADMIN" && <section aria-labelledby="new-case">
      <h2 id="new-case">Create a synthetic case</h2>
      <form action={create}>
        <input type="hidden" name="requestId" value={randomUUID()} />
        <label>Business name <input name="name" maxLength={160} required /></label>
        <button>Create case</button>
      </form>
    </section>}
    <h2>Recent cases</h2>
    {cases.length ? <ul>{cases.map(item => <li key={item.id}>
      <a href={"/applications/" + item.id}>{item.borrowers.display_name}</a> — {item.state}
    </li>)}</ul> : <p>No applications are available to this account.</p>}
  </main>;
}
