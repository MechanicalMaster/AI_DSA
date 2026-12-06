import { claimAuthMailJob,processAuthMailJob } from "./domain/borrower/jobs";
import { claimSubmissionJob,processSubmissionJob } from "./domain/submissions/jobs";
import { claimCamJob,processCamJob } from "./domain/cam/jobs";
import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import { jobConnection, claimDocumentJob, processDocumentJob } from "./workflows/document-jobs";

import { claimExtractionJob, processExtractionJob } from "./workflows/extraction-jobs";

import { claimFinancialJob, processFinancialJob } from "./domain/financials/snapshots";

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
      else {
        const financial = await claimFinancialJob(db);
        if (financial) await processFinancialJob(financial);
        else {const cam=await claimCamJob(db);if(cam)await processCamJob(cam);else{const send=await claimSubmissionJob(db);if(send)await processSubmissionJob(send);else{const authMail=await claimAuthMailJob(db);if(authMail)await processAuthMailJob(authMail);}}}
      }
    }
    if (process.argv.includes("--once")) break;
    if (!job) await setTimeout(1000);
  } while (!stopping);
} finally { await db.end(); }
