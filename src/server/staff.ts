import { createHash, createHmac, timingSafeEqual } from "node:crypto";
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
  return verifyPassword(subject, decoded.slice(separator + 1));
}

export async function verifyPassword(subject: string, supplied: string, allowField = false) {
  const config = replayConfig();
  const password = subject === "demo-admin" ? config.ADMIN_PASSWORD :
    subject === "demo-analyst" ? config.ANALYST_PASSWORD :
      allowField && config.FIELD_COPILOT && subject === "demo-field" ? process.env.FIELD_PASSWORD : undefined;
  if (!password || !timingSafeEqual(digest(password), digest(supplied))) return null;
  return activeStaff(subject, allowField);
}

function activeStaff(subject: string, allowField: boolean) {
  const role = subject === "demo-field" && allowField && replayConfig().FIELD_COPILOT
    ? "FIELD_EXECUTIVE" : subject === "demo-admin" ? "ADMIN" : subject === "demo-analyst" ? "ANALYST" : null;
  if (!role) return null;
  return database().user.findFirst({
    where: { authSubject: subject, active: true, role },
    select: { id: true, tenantId: true, role: true },
  });
}

function sign(payload: string) {
  return createHmac("sha256", replayConfig().SESSION_SECRET).update(payload).digest("hex");
}

export function staffTicket(subject: string) {
  const payload = subject + "." + (Date.now() + 30 * 60_000);
  return payload + "." + sign(payload);
}

export async function staffFromTicket(ticket?: string, allowField = false) {
  const match = /^(demo-admin|demo-analyst|demo-field)\.(\d{13})\.([a-f0-9]{64})$/.exec(ticket ?? "");
  if (!match || Number(match[2]) <= Date.now()) return null;
  const expected = sign(match[1] + "." + match[2]);
  if (!timingSafeEqual(Buffer.from(expected), Buffer.from(match[3]))) return null;
  return activeStaff(match[1], allowField);
}
