import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { bureauEvidence } from "../../../../../../domain/bureau/review";
import { staffFromTicket } from "../../../../../../server/staff";
import { WorkflowError } from "../../../../../../workflows/transition";

export default async function BureauSource({ params }: { params: Promise<{ id: string; evidenceId: string }> }) {
  const parsed = z.object({ id: z.uuid(), evidenceId: z.uuid() }).safeParse(await params);
  if (!parsed.success) notFound();
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const { id, evidenceId } = parsed.data;
  const source = await bureauEvidence(staff.id, id, evidenceId).catch(error => {
    if (error instanceof WorkflowError && error.status === 404) notFound();
    throw error;
  });
  if (!source) notFound();
  return <main className="borrower-workspace">
    <a href={`/applications/${id}/bureau`}>Back to bureau review</a>
    <section className="workspace-panel">
      <h1>Synthetic bureau evidence</h1>
      <p>Report row {source.locator.row}{source.locator.page ? ` · Page ${source.locator.page}` : ""}</p>
      <p className="source-text">{source.quote}</p>
      {source.document_id && <a href={`/api/documents/${source.document_id}/view`}>Download scanned original</a>}
    </section>
  </main>;
}
