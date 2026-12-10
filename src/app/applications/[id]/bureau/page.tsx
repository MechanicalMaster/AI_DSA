import { BureauReviewPanel } from "../../../../components/bureau-review";
import { bureauReviewData } from "../../../../domain/bureau/review";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { BureauPanel } from "../../../../components/bureau-panel";
import { mockBureauEnabled, staffBureau } from "../../../../domain/bureau/service";
import { staffFromTicket } from "../../../../server/staff";
import { WorkflowError } from "../../../../workflows/transition";

export default async function BureauWorkspace({ params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !mockBureauEnabled()) notFound();
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const data = await staffBureau(staff.id, id.data).catch(error => {
    if (error instanceof WorkflowError && error.status === 404) notFound();
    throw error;
  });
  const assessment = await bureauReviewData(staff.id, id.data);
  return <main className="borrower-workspace bureau-workspace">
    <a href={"/applications/" + id.data}>Back to application</a>
    <section className="workspace-panel">
      <h1>Synthetic bureau</h1>
      <BureauPanel applicationId={id.data} initial={data} staff/>
    </section>
    <BureauReviewPanel id={id.data} version={data.version} data={assessment}/>
  </main>;
}
