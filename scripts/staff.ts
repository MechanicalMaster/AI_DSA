import "dotenv/config";
import { seedPolicy } from "../src/domain/policy/store";
import { assertDemoTarget, replayConfig } from "../src/server/config";
import { database } from "../src/server/db";

const action = process.argv[2];
if (action !== "seed" && action !== "reset") throw new Error("Expected seed or reset");
if (replayConfig().MODE !== "replay") throw new Error("Staff seed/reset requires replay mode");
assertDemoTarget(replayConfig().DATABASE_URL);
const db = database();
const tenantId = "c0ed1700-0000-4000-8000-000000000001";
try {
  await db.$transaction(async tx => {
    for (const role of ["ADMIN", "ANALYST"] as const) {
      const authSubject = `demo-${role.toLowerCase()}`;
      await tx.user.upsert({
        where: { authSubject, tenantId },
        create: { tenantId, authSubject, role },
        update: action === "reset" ? { active: true, role } : {},
      });
    }
  });
  console.log(`Staff ${action} complete.`);
} finally {
  await db.$disconnect();
}

if(action==="seed") await seedPolicy();
