import "dotenv/config";
import { railwayConfig } from "./railway-config.mjs";
import { database } from "../src/server/db";
import { seedPolicy } from "../src/domain/policy/store";

// This is additive initialization of an explicitly designated hosted demo.
// Local seed/reset guards remain unchanged. Never reactivate or alter old users.
if (!railwayConfig().bootstrap) throw new Error("Set DEMO_BOOTSTRAP=1 to initialize demo staff and policy.");
const db = database();
try {
  for (const role of ["ADMIN", "ANALYST"] as const) {
    const authSubject = `demo-${role.toLowerCase()}`;
    const tenantId = "c0ed1700-0000-4000-8000-000000000001";
    const user = await db.user.upsert({
      where: { authSubject },
      create: { authSubject, tenantId, role },
      update: {},
    });
    if (user.tenantId !== tenantId || user.role !== role || !user.active)
      throw new Error("Existing demo account requires operator review; no account was reactivated or reassigned.");
  }
  await seedPolicy();
  console.log("Hosted demo staff and fictional policy initialized. No borrower cases or approvals were seeded.");
} finally {
  await db.$disconnect();
}
