import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import { jobConnection, claimDocumentJob, processDocumentJob } from "./workflows/document-jobs";

import { claimExtractionJob, processExtractionJob } from "./workflows/extraction-jobs";

let stopping = false;
process.on("SIGTERM", () => { stopping = true; });
process.on("SIGINT", () => { stopping = true; });
const db = await jobConnection();
try {
  do {
    const job = await claimDocumentJob(db);
    if (job) await processDocumentJob(job);
    if (!job) {
      const extraction = await claimExtractionJob(db);
      if (extraction) await processExtractionJob(extraction);
    }
    if (process.argv.includes("--once")) break;
    if (!job) await setTimeout(1000);
  } while (!stopping);
} finally { await db.end(); }
