import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { AnalystCopilot } from "../../../../components/analyst-copilot";
import { analystBrief } from "../../../../domain/copilot/service";
import { staffFromTicket } from "../../../../server/staff";
import { WorkflowError } from "../../../../workflows/transition";

export default async function CopilotPage({ params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const data = await analystBrief(staff.id,id.data).catch(error=>{
    if (error instanceof WorkflowError && error.status===404) notFound();
    throw error;
  });
  return <main className="borrower-workspace">
    <a href={`/applications/${id.data}`}>Back to application</a>
    <AnalystCopilot id={id.data} data={data}/>
  </main>;
}
