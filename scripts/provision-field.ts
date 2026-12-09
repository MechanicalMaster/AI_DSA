import "dotenv/config";
import { database } from "../src/server/db";
import { assertDemoTarget, replayConfig } from "../src/server/config";

const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
if (!config.FIELD_COPILOT || !process.env.FIELD_PASSWORD?.trim())
  throw Error("Configure the field workspace flag and field password before provisioning.");
const db = database();
try {
  const owner = await db.user.findFirstOrThrow({ where:{authSubject:"demo-admin",role:"ADMIN",active:true} });
  const existing = await db.user.findUnique({ where:{authSubject:"demo-field"} });
  if (existing && (existing.tenantId !== owner.tenantId || existing.role !== "FIELD_EXECUTIVE" || !existing.active))
    throw Error("The existing field account is out of scope or inactive.");
  if (!existing) await db.user.create({data:{authSubject:"demo-field",tenantId:owner.tenantId,role:"FIELD_EXECUTIVE"}});
  console.log("Field account is provisioned.");
} finally {
  await db.$disconnect();
}
