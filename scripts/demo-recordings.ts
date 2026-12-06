import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { fixtureOutput } from "../tests/helpers/pdf-output";
import { replayNarrative } from "../tests/helpers/credit-case";
import { assertDemoTarget, replayConfig } from "../src/server/config";
import { database } from "../src/server/db";
import { visibleCase } from "../src/domain/applications/cases";
import { jobConnection } from "../src/workflows/document-jobs";
import { loadContext } from "../src/domain/cam/context";
import { z } from "zod";
const config = replayConfig();
assertDemoTarget(config.DATABASE_URL);
if (config.MODE !== "replay")
  throw new Error("Synthetic recording authoring is forbidden in live mode.");
if (!process.env.REPLAY_EXTRACTION_DIR)
  throw new Error(
    "Set an explicit private REPLAY_EXTRACTION_DIR before preparing recordings.",
  );
const folder = resolve(process.env.REPLAY_EXTRACTION_DIR);
if (folder.startsWith(resolve("public")))
  throw new Error("Recordings must remain private.");
await mkdir(folder, { recursive: true, mode: 0o700 });
for (const name of [
  "financials.pdf",
  "bank-statement.pdf",
  "gst-summary.pdf",
  "reconciliation.pdf",
]) {
  const file = "fixtures/shree-electricals/" + name,
    sha256 = createHash("sha256")
      .update(await readFile(file))
      .digest("hex"),
    output = await fixtureOutput(file);
  await writeFile(
    resolve(folder, sha256 + ".json"),
    JSON.stringify({
      sha256,
      output,
      replayOnly: true,
      origin: "Explicit synthetic PDF transcription; not a model run",
    }),
    { mode: 0o600 },
  );
}
const at = process.argv.indexOf("--application-id");
if (at >= 0) {
  if (!process.env.REPLAY_CAM_DIR)
    throw new Error("Set REPLAY_CAM_DIR for explicit CAM recording authoring.");
  const id = z.uuid().parse(process.argv[at + 1]),
    db = database(),
    admin = await db.user.findUniqueOrThrow({
      where: { authSubject: "demo-admin" },
    });
  if (
    !admin.active ||
    admin.role !== "ADMIN" ||
    !(await visibleCase(admin.id, id))
  )
    throw new Error("Application unavailable to the demo admin.");
  const queue = await jobConnection();
  try {
    const context = await loadContext(queue, id),
      inputHash = createHash("sha256")
        .update(JSON.stringify(context))
        .digest("hex");
    await mkdir(process.env.REPLAY_CAM_DIR, { recursive: true, mode: 0o700 });
    await writeFile(
      resolve(process.env.REPLAY_CAM_DIR, inputHash + ".json"),
      JSON.stringify({
        inputHash,
        output: replayNarrative(),
        replayOnly: true,
      }),
      { mode: 0o600 },
    );
  } finally {
    await queue.end();
    await db.$disconnect();
  }
}
console.log(
  "Explicit hash-matched synthetic replay recordings prepared. No application rows or live providers were changed.",
);
