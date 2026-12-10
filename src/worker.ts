import { checkExpiredBureauPackages } from "./domain/bureau/invalidation";
import { mockBureauEnabled } from "./domain/bureau/service";
import { claimMockBureau, processMockBureau } from "./domain/bureau/jobs";
import { claimLenderSend, processLenderSend } from "./domain/lender-packages/jobs";
import { pollMeetingControllers,stopMeetingControllers } from "./domain/meetings/controller";
import {
  pollVoiceControllers,
  stopVoiceControllers,
} from "./domain/voice/controller";
import { claimAuthMailJob, processAuthMailJob } from "./domain/borrower/jobs";
import {
  claimSubmissionJob,
  processSubmissionJob,
} from "./domain/submissions/jobs";
import { claimCamJob, processCamJob } from "./domain/cam/jobs";
import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import {
  jobConnection,
  claimDocumentJob,
  processDocumentJob,
} from "./workflows/document-jobs";

import {
  claimExtractionJob,
  processExtractionJob,
} from "./workflows/extraction-jobs";

import {
  claimFinancialJob,
  processFinancialJob,
} from "./domain/financials/snapshots";

let voicePolling = false;
const voiceTick = () => {
  if (voicePolling) return;
  voicePolling = true;
  void pollVoiceControllers()
    .then(()=>pollMeetingControllers())
    .catch(() =>
      console.error("Voice controller unavailable; inspect session state."),
    )
    .finally(() => {
      voicePolling = false;
    });
};
const voiceTimer = setInterval(voiceTick, 500);
let stopping = false;
let nextBureauExpiry = 0;
process.on("SIGTERM", () => {
  stopping = true;
});
process.on("SIGINT", () => {
  stopping = true;
});
const db = await jobConnection();
// IPC is present only under the hosted supervisor; local worker behavior is unchanged.
const heartbeat = () => process.send?.({ type: "worker-heartbeat" });
heartbeat();
const deploymentHeartbeat = setInterval(heartbeat, 5000);
try {
  do {
    if (process.argv.includes("--once")) { await pollVoiceControllers(); await pollMeetingControllers(); }
    if (mockBureauEnabled() && Date.now() >= nextBureauExpiry) {
      await checkExpiredBureauPackages();
      nextBureauExpiry = Date.now() + 30_000;
    }
    const job = await claimDocumentJob(db);
    if (job) await processDocumentJob(job);
    if (!job) {
      const extraction = await claimExtractionJob(db);
      if (extraction) await processExtractionJob(extraction);
      else {
        const financial = await claimFinancialJob(db);
        if (financial) await processFinancialJob(financial);
        else {
          const cam = await claimCamJob(db);
          if (cam) await processCamJob(cam);
          else {
            const send = await claimSubmissionJob(db);
            if (send) await processSubmissionJob(send);
            else {
              const lenderSend = await claimLenderSend(db);
              if (lenderSend) await processLenderSend(lenderSend);
              else {
                const authMail = await claimAuthMailJob(db);
                if (authMail) await processAuthMailJob(authMail);
                else {
                  const bureau = await claimMockBureau(db);
                  if (bureau) await processMockBureau(bureau);
                }
              }
            }
          }
        }
      }
    }
    if (process.argv.includes("--once")) break;
    if (!job) await setTimeout(1000);
  } while (!stopping);
} finally {
  clearInterval(deploymentHeartbeat);
  clearInterval(voiceTimer);
  stopVoiceControllers();
  stopMeetingControllers();
  await db.end();
}
