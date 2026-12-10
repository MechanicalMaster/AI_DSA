import { bureauDocumentAllowed } from "../../../../../domain/bureau/intake";
import { cookies } from "next/headers";
import { z } from "zod";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { staffFromTicket } from "../../../../../server/staff";
import { visibleCase } from "../../../../../domain/applications/cases";
import { database } from "../../../../../server/db";
import { objectPath } from "../../../../../adapters/private-storage";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = crypto.randomUUID();
  const headers = { "Cache-Control": "private, no-store" };
  const error = (status: number, message: string) => Response.json({error:{code:"DOCUMENT_UNAVAILABLE",message},requestId},{status,headers});
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) return error(401,"Sign in required.");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return error(404,"Document unavailable.");
  const document = await database().documents.findUnique({where:{id}});
  if (!document || !await visibleCase(staff.id,document.application_id)) return error(404,"Document unavailable.");
  if ((document.type === "BUREAU" || document.declared_type === "BUREAU") &&
      !await bureauDocumentAllowed(staff.id, document.application_id, id)) return error(404, "Document unavailable.");
  if (document.status !== "READY") return error(422,"Document remains in quarantine or needs manual review.");
  try {
    const bytes = await readFile(objectPath(document.object_key));
    if (createHash("sha256").update(bytes).digest("hex") !== document.sha256) return error(422,"File integrity review required.");
    return new Response(bytes, {headers:{...headers,"Content-Type":"application/pdf",
      "Content-Disposition":`attachment; filename="document-${id}.pdf"`,
      "Content-Security-Policy":"sandbox; default-src 'none'", "X-Content-Type-Options":"nosniff"}});
  } catch { return error(503,"Private file unavailable. Please retry."); }
}
