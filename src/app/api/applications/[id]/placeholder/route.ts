import { cookies } from "next/headers";
import { staffFromTicket } from "../../../../../server/staff";
import { visibleCase } from "../../../../../domain/applications/cases";
import { placeholderPdf } from "../../../../../server/placeholder-pdf";

export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const requestId = crypto.randomUUID();
  const headers = { "Cache-Control": "private, no-store" };
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) return Response.json({ error: { code: "UNAUTHENTICATED", message: "Sign in required." }, requestId }, { status: 401, headers });
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) return Response.json({ error: { code: "NOT_FOUND", message: "Case unavailable." }, requestId }, { status: 404, headers });
  try {
    const pdf = await placeholderPdf({ id: app.id, name: app.borrowers.display_name, state: app.state, version: app.version });
    return new Response(new Uint8Array(pdf), { headers: { ...headers,
      "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="placeholder-${app.id}.pdf"` } });
  } catch {
    return Response.json({ error: { code: "PDF_UNAVAILABLE", message: "PDF rendering failed. Please retry." }, requestId }, { status: 503, headers });
  }
}
