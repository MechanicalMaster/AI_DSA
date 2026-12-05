import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import { jobConnection, claimDocumentJob, processDocumentJob } from "./workflows/document-jobs";

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });
const db = await jobConnection();
try {
  do {
    const job = await claimDocumentJob(db);
    if (job) await processDocumentJob(job);
    if (process.argv.includes("--once")) break;
    if (!job) await setTimeout(1000);
  } while (!stopping);
} finally { await db.end(); }
