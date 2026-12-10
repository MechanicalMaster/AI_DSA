import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { copilotDeclaration } from "../../../../../../domain/copilot/service";
import { staffFromTicket } from "../../../../../../server/staff";
import { WorkflowError } from "../../../../../../workflows/transition";

export default async function Declaration({ params }: { params: Promise<{ id: string; evidenceId: string }> }) {
  const paramsResult = z.object({ id: z.uuid(), evidenceId: z.uuid() }).safeParse(await params);
  if (!paramsResult.success) notFound();
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const {id,evidenceId}=paramsResult.data;
  const claim = await copilotDeclaration(staff.id,id,evidenceId).catch(error=>{
    if (error instanceof WorkflowError && error.status===404) notFound();
    throw error;
  });
  return <main className="borrower-workspace">
    <a href={`/applications/${id}/copilot`}>Back to analyst copilot</a>
    <section className="workspace-panel"><h1>Borrower declaration</h1><p>{claim.text}</p></section>
  </main>;
}
