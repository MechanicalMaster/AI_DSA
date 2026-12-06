import {
  CaseContext,
  StatusBadge,
} from "../../../../components/case-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { jobConnection } from "../../../../workflows/document-jobs";
import { creditReadiness } from "../../../../domain/credit/gates";
import { Command, NarrativeEditor } from "./controls";
export default async function Cam({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app) notFound();
  const db = await jobConnection();
  try {
    const cams = (
      await db.query(
        "SELECT * FROM cams WHERE application_id=$1 ORDER BY revision DESC",
        [app.id],
      )
    ).rows;
    const cam = cams.find((c) => c.id === app.current_cam_id);
    const approvals = (
      await db.query(
        "SELECT * FROM approvals WHERE application_id=$1 ORDER BY created_at DESC",
        [app.id],
      )
    ).rows;
    const credit = approvals.find(
      (a) =>
        a.kind === "CREDIT" &&
        a.status === "ACTIVE" &&
        a.input_version === app.material_version,
    );
    const consent = (
      await db.query(
        "SELECT * FROM consents WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1",
        [app.id],
      )
    ).rows[0];
    const evaluation = (
      await db.query(
        "SELECT id FROM evaluations WHERE analysis_id=$1 ORDER BY created_at DESC LIMIT 1",
        [app.current_analysis_id],
      )
    ).rows[0];
    const jobs = (
      await db.query(
        "SELECT status,last_error FROM jobs WHERE type='cam.generate' AND payload->>'applicationId'=$1 ORDER BY created_at DESC LIMIT 1",
        [app.id],
      )
    ).rows;
    const submission = (
      await db.query(
        "SELECT * FROM submissions WHERE application_id=$1 ORDER BY created_at DESC LIMIT 1",
        [app.id],
      )
    ).rows[0];
    const receipt = submission
      ? (
          await db.query(
            "SELECT * FROM mailbox_receipts WHERE submission_id=$1",
            [submission.id],
          )
        ).rows[0]
      : null;
    const delivery = submission?.provider_message_id
      ? (
          await db.query(
            "SELECT * FROM email_events WHERE provider_message_id=$1 ORDER BY occurred_at DESC,id DESC",
            [submission.provider_message_id],
          )
        ).rows
      : [];
    const analyst = staff.role === "ANALYST" && app.analyst_id === staff.id;
    const blockers =
      analyst && app.current_analysis_id && !credit
        ? await creditReadiness(
            staff.id,
            app.id,
            app.current_analysis_id,
            app.version,
          )
        : [];
    return (
      <main className="cam-workspace">
        <CaseContext
          id={app.id}
          name={app.borrowers.display_name}
          state={app.state}
        />
        <a href={"/applications/" + app.id}>Application detail</a>
        <h1>CAM review and submission</h1>
        <p>
          {app.borrowers.display_name} · {app.state}
        </p>
        <p>
          SYNTHETIC DEMO. Independent lender review required. Replay is not live
          model or mailbox evidence.
        </p>
        <p>
          <a href={"/applications/" + app.id + "/credit"}>
            Credit evidence and queries
          </a>{" "}
          · <a href={"/applications/" + app.id + "/policy"}>Policy match</a> ·{" "}
          <a href={"/applications/" + app.id + "/cam"}>Refresh CAM</a>
        </p>
        <section className="workspace-panel">
          <h2>Credit approval</h2>
          {blockers.map((b) => (
            <p key={b}>{b}</p>
          ))}
          {credit ? (
            <p>Current credit approval: {credit.id}</p>
          ) : (
            analyst &&
            app.current_analysis_id &&
            evaluation && (
              <Command
                path={"/api/applications/" + app.id + "/credit-approve"}
                body={{
                  analysisId: app.current_analysis_id,
                  evaluationId: evaluation.id,
                  expectedVersion: app.version,
                }}
                label="Approve current credit snapshot"
                fields={[
                  {
                    key: "repaymentReview",
                    label:
                      "Repayment timing, recovery source and proposed cost review",
                    multiline: true,
                  },
                ]}
              />
            )
          )}
        </section>
        <section className="workspace-panel">
          <h2>Sharing consent</h2>
          <p>
            {consent?.value
              ? "Sharing consent recorded"
              : "Sharing consent missing or revoked"}
            . Analyst attestation records evidence reviewed outside this staff
            screen.
          </p>
          {analyst && app.state !== "SUBMITTED" && (
            <Command
              path={"/api/applications/" + app.id + "/share-consent"}
              body={{ expectedVersion: app.version }}
              label="Record sharing consent decision"
              fields={[
                {
                  key: "value",
                  label:
                    "I verified explicit consent to share this synthetic CAM with the approved test mailbox",
                  checkbox: true,
                },
                {
                  key: "note",
                  label: "Consent source and scope reviewed",
                  multiline: true,
                },
              ]}
            />
          )}
        </section>
        <section className="workspace-panel">
          <h2>Draft and revisions</h2>
          {jobs.map((j, i) => (
            <p role="status" key={i}>
              Generation: {j.status} {j.last_error}
            </p>
          ))}
          {analyst &&
            credit &&
            ["CREDIT_APPROVED", "CAM_DRAFT", "CAM_APPROVED"].includes(
              app.state,
            ) && (
              <Command
                path={"/api/applications/" + app.id + "/cam"}
                body={{
                  expectedVersion: app.version,
                  creditApprovalId: credit.id,
                }}
                label="Generate CAM draft"
              />
            )}
          {cam && (
            <>
              <h3>
                Current revision {cam.revision} · {cam.mode}
              </h3>
              <p>SHA256 {cam.sha256}</p>
              <p>
                <a href={"/api/cams/" + cam.id + "/view"}>
                  Download current CAM PDF
                </a>
              </p>
              <iframe
                title="Current CAM preview"
                src={"/api/cams/" + cam.id + "/view"}
                style={{ width: "100%", height: 650, border: "1px solid #ccd" }}
              />
              {analyst &&
                credit &&
                ["CAM_DRAFT", "CAM_APPROVED"].includes(app.state) && (
                  <>
                    <p>
                      Source claims must quote indexed evidence exactly. Other
                      text is labelled inference; financial numbers come from
                      the renderer. Saving creates an immutable new revision and
                      requires approval again.
                    </p>
                    <NarrativeEditor
                      path={"/api/cams/" + cam.id}
                      body={{
                        expectedVersion: app.version,
                        creditApprovalId: credit.id,
                      }}
                      initial={cam.sections_json}
                      evidence={cam.context_json.evidence}
                    />
                    {app.state === "CAM_DRAFT" && consent?.value && (
                      <Command
                        path={"/api/cams/" + cam.id + "/approve"}
                        body={{
                          expectedVersion: app.version,
                          sha256: cam.sha256,
                          consentId: consent.id,
                        }}
                        label="Approve exact CAM revision"
                      />
                    )}
                  </>
                )}
            </>
          )}
        </section>
        <section className="workspace-panel">
          <h2>Test email submission</h2>
          <p>
            Mode:{" "}
            {process.env.MODE === "live"
              ? "live"
              : "replay - no external email"}
            . Provider acceptance, recipient-server delivery and verified
            mailbox attachment receipt are separate evidence.
          </p>
          {analyst &&
            app.state === "CAM_APPROVED" &&
            cam &&
            consent?.value &&
            (!submission ||
              (["FAILED", "CANCELLED"].includes(submission.status) &&
                submission.cam_id !== cam.id)) && (
              <Command
                path={"/api/cams/" + cam.id + "/send"}
                body={{
                  expectedVersion: app.version,
                  sha256: cam.sha256,
                  consentId: consent.id,
                }}
                label={
                  process.env.MODE === "live"
                    ? "Send approved CAM to test mailbox"
                    : "Replay approved CAM submission"
                }
                fields={[
                  { key: "recipient", label: "Allowlisted test recipient" },
                ]}
              />
            )}
          {submission && (
            <section>
              <p>
                Status:{" "}
                <StatusBadge
                  value={submission.status}
                  label={submission.status}
                />{" "}
                · Recipient: {submission.recipient} · Mode: {submission.mode}
              </p>
              <p>Approved attachment SHA256: {submission.sha256}</p>
              <p>
                Provider ID:{" "}
                {submission.provider_message_id ?? "Not acknowledged"} ·
                Accepted at: {submission.sent_at?.toISOString() ?? "Pending"}
              </p>
              <p>{submission.issue}</p>
              {submission.status === "UNKNOWN_DELIVERY" && (
                <p role="alert">
                  Do not resend. An operator must reconcile this request in the
                  provider dashboard using the submission ID and idempotency
                  key. New send requests for this case are blocked.
                </p>
              )}
              {analyst &&
                app.state === "CAM_APPROVED" &&
                cam?.id === submission.cam_id &&
                ["FAILED", "CANCELLED"].includes(submission.status) && (
                  <Command
                    path={"/api/cams/" + cam.id + "/send"}
                    body={{
                      expectedVersion: app.version,
                      sha256: cam.sha256,
                      consentId: submission.consent_id,
                      recipient: submission.recipient,
                      retry: true,
                    }}
                    label="Retry definitively unsent submission"
                  />
                )}
              {analyst &&
                submission.mode === "live" &&
                submission.status === "UNKNOWN_DELIVERY" && (
                  <Command
                    path={"/api/submissions/" + submission.id + "/reconcile"}
                    body={{ expectedVersion: app.version }}
                    label="Reconcile provider acceptance without resending"
                    fields={[
                      {
                        key: "providerId",
                        label: "Message ID found in the provider dashboard",
                      },
                    ]}
                  />
                )}
              <p>
                Mailbox receipt:{" "}
                {receipt
                  ? "Attachment hash verified by analyst"
                  : "Not verified"}
              </p>
              {delivery.map((e) => (
                <p key={e.id}>
                  {e.type} · {e.occurred_at.toISOString()}
                </p>
              ))}
              {analyst &&
                submission.mode === "live" &&
                submission.status === "ACCEPTED" &&
                !receipt && (
                  <Command
                    path={"/api/submissions/" + submission.id + "/receipt"}
                    body={{ expectedVersion: app.version }}
                    label="Verify actual mailbox attachment receipt"
                    fields={[
                      {
                        key: "sha256",
                        label:
                          "SHA256 of attachment downloaded from the actual mailbox",
                      },
                      {
                        key: "note",
                        label: "Mailbox receipt evidence and timestamp",
                        multiline: true,
                      },
                    ]}
                  />
                )}
            </section>
          )}
        </section>
        <section className="workspace-panel">
          <h2>Revision history</h2>
          {cams.map((c) => (
            <p key={c.id}>
              v{c.revision} · {c.mode} ·{" "}
              <a href={"/api/cams/" + c.id + "/view"}>PDF</a> · {c.sha256}
            </p>
          ))}
        </section>
      </main>
    );
  } finally {
    await db.end();
  }
}
