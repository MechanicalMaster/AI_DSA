import { createHash, timingSafeEqual } from "node:crypto";
import { replayConfig } from "./config";
import { database } from "./db";

function digest(s: string) {
  return createHash("sha256").update(s).digest();
}

export async function authenticate(header: string | null) {
  const credentials = /^Basic ([A-Za-z0-9+/]+=*)$/i.exec(header ?? "");
  if (!credentials) return null;
  const decoded = Buffer.from(credentials[1], "base64").toString("utf8");
  const separator = decoded.indexOf(":");
  if (separator < 0) return null;
  const subject = decoded.slice(0, separator);
  const config = replayConfig();
  const password = subject === "demo-admin" ? config.ADMIN_PASSWORD :
    subject === "demo-analyst" ? config.ANALYST_PASSWORD : undefined;
  if (!password || !timingSafeEqual(digest(password), digest(decoded.slice(separator + 1)))) return null;
  return database().user.findFirst({
    where: { authSubject: subject, active: true },
    select: { id: true, tenantId: true, role: true },
  });
}
