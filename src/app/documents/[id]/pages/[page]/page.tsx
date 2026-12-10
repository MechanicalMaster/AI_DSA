import { bureauDocumentAllowed } from "../../../../../domain/bureau/intake";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { staffFromTicket } from "../../../../../server/staff";
import { database } from "../../../../../server/db";
import { visibleCase } from "../../../../../domain/applications/cases";

export default async function Source({
  params,
}: {
  params: Promise<{ id: string; page: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const { id, page } = await params;
  if (!z.uuid().safeParse(id).success || !/^\d+$/.test(page)) notFound();
  const doc = await database().documents.findUnique({ where: { id } });
  if (
    !doc ||
    doc.status !== "READY" ||
    !(await visibleCase(staff.id, doc.application_id))
  )
    notFound();
  if ((doc.type === "BUREAU" || doc.declared_type === "BUREAU") &&
      !await bureauDocumentAllowed(staff.id, doc.application_id, id)) notFound();
  const source = await database().document_pages.findUnique({
    where: { document_id_page: { document_id: id, page: Number(page) } },
  });
  if (!source || source.source_hash !== doc.sha256) notFound();
  return (
    <main>
      <a href={"/applications/" + doc.application_id}>Application</a>
      <p>
        <a href={"/api/documents/" + id + "/view"}>Download source PDF</a>
      </p>
      <p className="eyebrow">Source evidence / Read only</p>
      <h1>Source page {page}</h1>
      <p>Document {id}</p>
      <pre className="source-text">{source.text}</pre>
    </main>
  );
}
