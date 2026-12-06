import { WebCall } from "./voice";
import { prompt } from "../../../domain/voice/dialogue";
import { Command } from "../../applications/[id]/cam/controls";
import { jobConnection } from "../../../workflows/document-jobs";
import { StatusBadge } from "../../../components/case-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { staffFromTicket } from "../../../server/staff";
import { database } from "../../../server/db";
export default async function Lead({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const id = (await params).id;
  if (staff.role !== "ADMIN" || !z.uuid().safeParse(id).success) notFound();
  const lead = await database().leads.findFirst({
    where: { id, tenant_id: staff.tenantId },
    include: {
      lead_events: { orderBy: { created_at: "asc" } },
      lead_import_previews: true,
    },
  });
  if (!lead) notFound();
  const db = await jobConnection();
  let calls: any[];
  try {
    calls = (
      await db.query(
        "SELECT c.*,COALESCE((SELECT jsonb_agg(jsonb_build_object('id',e.id,'text',e.transcript) ORDER BY e.created_at) FROM voice_events e WHERE e.call_id=c.id AND e.transcript IS NOT NULL),'[]'::jsonb) AS transcript FROM voice_calls c WHERE lead_id=$1 ORDER BY created_at DESC",
        [lead.id],
      )
    ).rows;
  } finally {
    await db.end();
  }
  const active = calls.find((c) =>
    ["PENDING", "ACTIVE", "CONNECTING", "UNKNOWN_DELIVERY"].includes(c.status),
  );
  return (
    <main className="lead-detail">
      <a href="/leads">Leads</a>
      <div className="page-header">
        <div>
          <p className="eyebrow">Lead record / {lead.lead_ref}</p>
          <h1>{lead.business_name}</h1>
        </div>
        <StatusBadge value={lead.status} />
      </div>
      <dl className="record-metadata">
        {[
          ["Reference", lead.lead_ref],
          ["Status", lead.status],
          ["Contact", lead.contact_name],
          ["Phone", lead.phone],
          ["Email", lead.email],
          ["City", lead.city],
          ["Category", lead.category],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value ?? "Not supplied"}</dd>
          </div>
        ))}
      </dl>
      <p>
        {lead.phone
          ? "A contact value is recorded. No contact consent or dialing permission is implied."
          : "Not dialable: no phone was supplied."}
      </p>
      <p>No calls or invitations are initiated by this import flow.</p>
      <WebCall
        leadId={lead.id}
        version={lead.version}
        suppressed={Boolean(lead.suppressed_at)}
        active={
          active
            ? {
                id: active.id,
                mode: active.mode,
                status: active.status,
                stage: active.stage,
                prompt: prompt(active),
              }
            : null
        }
      />
      <section className="workspace-panel">
        <h2>Call history</h2>
        {!calls.length && <p>No calls recorded.</p>}
        {calls.map((call) => (
          <section key={call.id}>
            <h3>
              {call.mode} · {call.status} ·{" "}
              {call.disposition ?? "Pending outcome"}
            </h3>
            <p>
              Browser call · {call.duration_seconds ?? "Unknown"} seconds ·
              Intent: {call.intent}
            </p>
            <p>{call.summary}</p>
            {call.callback_at && (
              <p>
                Manual callback request:{" "}
                {new Date(call.callback_at).toLocaleString("en-IN", {
                  timeZone: "Asia/Kolkata",
                })}{" "}
                IST · Not automatically scheduled
              </p>
            )}
            {call.issue && <p role="alert">{call.issue}</p>}
            {call.application_id ? (
              <p>
                <a href={"/applications/" + call.application_id}>
                  Open linked application
                </a>
              </p>
            ) : (
              call.disposition === "INTERESTED" &&
              call.invite_consent &&
              !lead.suppressed_at && (
                <Command
                  path={"/api/leads/" + lead.id + "/invite"}
                  body={{ callId: call.id }}
                  label="Create consented invitation"
                />
              )
            )}
            <details>
              <summary>Transcript and provider evidence</summary>
              <p>
                Provider: {call.provider_id ?? "Replay / not connected"} ·
                Transcript retention{" "}
                {call.record_consent ? "permitted" : "currently not permitted"}
              </p>
              {call.transcript.map((t: any) => (
                <blockquote key={t.id}>{t.text}</blockquote>
              ))}
            </details>
          </section>
        ))}
      </section>
      {!lead.suppressed_at && (
        <section className="workspace-panel">
          <h2>Contact preference</h2>
          <Command
            path={"/api/leads/" + lead.id + "/suppress"}
            body={{ expectedVersion: lead.version }}
            label="Record opt-out and suppress contact"
            fields={[
              {
                key: "optOut",
                label:
                  "The participant explicitly asked to stop further contact",
                checkbox: true,
              },
              {
                key: "note",
                label: "Opt-out source and scope",
                multiline: true,
              },
            ]}
          />
          <p>
            Queued invitations will be cancelled and active links revoked.
            Already dispatched mail cannot be recalled.
          </p>
        </section>
      )}
      <section className="provenance-panel">
        <h2>Import provenance</h2>
        <p>
          Worksheet row {lead.source_row} · Uploaded file SHA256{" "}
          {lead.lead_import_previews.file_hash}
        </p>
      </section>
      <section className="workspace-panel">
        <h2>Timeline</h2>
        {lead.lead_events.map((e) => (
          <p key={e.id}>
            {e.type} ·{" "}
            {e.created_at.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}{" "}
            IST
          </p>
        ))}
      </section>
    </main>
  );
}
