import "dotenv/config";
import { database } from "./server/db";

const db = database();
try {
  await db.user.count();
  console.log("Replay worker startup check passed. Staff database is reachable.");
} finally {
  await db.$disconnect();
}
