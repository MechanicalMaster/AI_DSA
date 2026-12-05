import { authenticate } from "../../../../server/staff";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ area: string }> }) {
  const { area } = await context.params;
  const requestId = crypto.randomUUID();
  const headers = new Headers({ "Cache-Control": "private, no-store" });
  const error = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message }, requestId }, { status, headers });

  if (area !== "admin" && area !== "analyst") return error(404, "NOT_FOUND", "Unknown staff area.");
  const staff = await authenticate(request.headers.get("authorization"));
  if (!staff) {
    headers.set("WWW-Authenticate", 'Basic realm="CreditOS local replay", charset="UTF-8"');
    return error(401, "UNAUTHENTICATED", "Active staff credentials required.");
  }
  if (staff.role !== area.toUpperCase()) return error(403, "FORBIDDEN", "Role does not have access.");
  return Response.json({ data: staff, requestId }, { headers });
}
