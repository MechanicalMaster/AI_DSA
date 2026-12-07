import { PageHeader } from "../../../../components/page-header";
import { Mail, Send, History } from "lucide-react";
import { CaseContext, StatusBadge } from "../../../../components/case-workspace";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { jobConnection } from "../../../../workflows/document-jobs";
import { openMail } from "../../../../domain/borrower/crypto";
import { authBodySchema } from "../../../../adapters/auth-email";
import { Command } from "../cam/controls";
export const metadata = {
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};
export default async function InviteAdmin({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  const app = await visibleCase(staff.id, (await params).id);
  if (!app || staff.role !== "ADMIN") notFound();
  const db = await jobConnection();
  try {
    const invites = (
      await db.query(
        "SELECT *,expires_at>now() AS unexpired FROM invitations WHERE application_id=$1 ORDER BY created_at DESC",
        [app.id],
      )
    ).rows;
    const mail = (
      await db.query(
        `SELECT m.*,i.revoked_at,i.expires_at>now() AS valid_invite,c.consumed_at FROM auth_mail m JOIN invitations i ON i.id=m.invitation_id
   LEFT JOIN otp_challenges c ON c.id=m.challenge_id WHERE m.application_id=$1 ORDER BY m.created_at DESC`,
        [app.id],
      )
    ).rows;
    return (
      <main className="invitation-workspace">
        <CaseContext
          id={app.id}
          name={app.borrowers.display_name}
          state={app.state}
        />
        <PageHeader title="Borrower invitation" description="Give your borrower secure access to complete their application.">
          <a className="secondary-action" href={"/applications/" + app.id}>Application detail</a>
        </PageHeader>
        <div className="invitation-columns">
        <section className="workspace-panel invitation-compose">
          <div className="panel-heading"><span className="panel-icon"><Send size={19} aria-hidden="true" /></span><div><p className="eyebrow">BORROWER ACCESS</p><h2>Create an invitation</h2></div></div>
          <p className="page-description">Confirm the participant's email and permission before sending. A new invitation replaces previous links and borrower sessions for this case.</p>
        {["DRAFT", "ONBOARDING", "COLLECTING"].includes(app.state) ? (
          <Command
            path={"/api/applications/" + app.id + "/invitations"}
            body={{ expectedVersion: app.version }}
            label="Create and send invitation"
            fields={[
              { key: "email", label: "Confirmed borrower email" },
              {
                key: "emailConfirmed",
                label:
                  "I confirmed this email with the consenting test participant",
                checkbox: true,
              },
              {
                key: "inviteConsent",
                label:
                  "The test participant explicitly permitted this invitation",
                checkbox: true,
              },
              {
                key: "consentNote",
                label: "Invitation consent source and scope",
                multiline: true,
              },
            ]}
          />
        ) : <p>Invitations are available while this case is open for onboarding.</p>}
        </section>
        <div className="invitation-records">
        <section className="workspace-panel">
          <div className="panel-heading"><History size={19} aria-hidden="true" /><h2>Invitation history</h2><span className="count-label">{invites.length}</span></div>
          {!invites.length && <p className="empty-caption">No invitations yet. Create one to give the borrower access.</p>}
          {invites.map((i) => (
            <section className="invitation-record" key={i.id}>
              <div className="invitation-record-heading"><strong>{i.email}</strong><StatusBadge value={i.revoked_at ? "REVOKED" : i.unexpired ? "ONBOARDING" : "UNKNOWN"} label={i.revoked_at ? "Revoked" : i.unexpired ? "Active" : "Expired"} /></div>
              <p className="record-caption">Expires <time dateTime={i.expires_at.toISOString()}>{new Intl.DateTimeFormat("en-IN", {dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(i.expires_at)} IST</time></p>
              {!i.revoked_at && (
                <Command
                  path={"/api/invitations/" + i.id + "/revoke"}
                  body={{ expectedVersion: app.version }}
                  label="Revoke invitation and sessions"
                  variant="outline"
                />
              )}
            </section>
          ))}
        </section>
        <section className="workspace-panel">
          <div className="panel-heading"><Mail size={19} aria-hidden="true" /><h2>Mail delivery</h2></div>
          {!mail.length && <p className="empty-caption">Email activity will appear here after an invitation is created.</p>}
          <p>
            {process.env.MODE === "live"
              ? "Live provider delivery"
              : "REPLAY ONLY - no external email. This admin-only mailbox exposes synthetic test messages for verification."}
          </p>
          {mail.map((m) => {
            const canPreview =
              process.env.MODE !== "live" &&
              m.mode === "replay" &&
              m.status === "REPLAY_ACCEPTED" &&
              !m.revoked_at &&
              m.valid_invite &&
              m.expires_at > new Date() &&
              !m.consumed_at;
            const body = canPreview
              ? authBodySchema.parse(openMail(m.id, m.encrypted_body))
              : null;
            return (
              <section className="mail-record" key={m.id}>
                <div className="invitation-record-heading"><span className="eyebrow">{m.kind}</span><StatusBadge value={m.status} /></div>
                <p className="delivery-reference">{m.provider_message_id ?? "Awaiting provider"}</p>
                <p>{m.issue}</p>
                {body?.kind === "INVITATION" && (
                  <p>
                    <a href={"/invitations/" + body.token}>
                      Open replay invitation
                    </a>
                  </p>
                )}
                {body?.kind === "OTP" && (
                  <p>
                    Replay verification code: <output>{body.code}</output>
                  </p>
                )}
              </section>
            );
          })}
        </section>
        </div>
        </div>
        <p className="supporting-link">
          <a href={"/applications/" + app.id + "/invitation"}>
            Refresh invitations and mail
          </a>
        </p>
      </main>
    );
  } finally {
    await db.end();
  }
}
