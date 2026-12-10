import { fundingConversation } from "../../domain/borrower-profile/funding-conversation";
import { BorrowerExperience } from "./borrower-experience";
import { BureauPanel } from "../../components/bureau-panel";
import { borrowerBureau, mockBureauEnabled } from "../../domain/bureau/service";
import { StatusBadge } from "../../components/case-workspace";
import { BadgeCheck } from "lucide-react";
import { readBorrowerProfile } from "../../domain/borrower-profile/service";
import { release02Features } from "../../domain/release02/features";
import { AppointmentPanel } from "./appointment-panel";
import { Journey } from "./journey";
import { cookies } from "next/headers";
import { borrowerSession } from "../../domain/borrower/service";
import { BorrowerSignout } from "./signout";
export const metadata = {
  title: "CreditOS borrower application",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};
export default async function Borrower() {
  const token = (await cookies()).get("borrower")?.value;
  const session = await borrowerSession(token);
  const data =
    session && token ? await readBorrowerProfile(token, session.applicationId) : null;
  const bureau = session && token && mockBureauEnabled() ? await borrowerBureau(token, session.applicationId) : null;
  const features = release02Features();
  if (session && data && features.BORROWER_UX_02 && features.INTELLIGENCE_02A && features.DIY_CONVERSATION) {
    const draft = data.editable && token ? await fundingConversation(token, session.applicationId) : null;
    return <BorrowerExperience id={session.applicationId} business={session.business} email={session.email}
      data={data} draft={draft} voice={features.DIY_VOICE} realtime={features.DIY_VOICE && features.BORROWER_REALTIME_VOICE} appointments={features.FIELD_COPILOT} bureau={bureau} />;
  }
  return (
    <main className="borrower-workspace">
      <p className="eyebrow">Borrower portal · Synthetic demo</p>
      <h1>Your application</h1>
      {session ? (
        <>
          <section className="borrower-identity">
            <div className="verified-email">
              <BadgeCheck size={16} aria-hidden="true" />
              Email verified: {session.email}
            </div>
            <h2>{session.business}</h2>
            <p>
              Status: <StatusBadge value={session.state} />
            </p>
            <details>
              <summary>Application reference</summary>
              <p className="record-id">
                Application ID: {session.applicationId}
              </p>
            </details>
          </section>
          <p className="saved-notice">
            Your application is saved. Return to this page to resume. After
            inactivity or expiry, use your invitation and verify your email
            again.
          </p>
          {data && <Journey id={session.applicationId} data={data} guidedFunding={features.DIY_CONVERSATION} guidedVoice={features.DIY_VOICE} />}
          {features.FIELD_COPILOT && <AppointmentPanel id={session.applicationId} />}
          {bureau && <section className="journey-panel">
            <h2>Bureau permissions</h2>
            <BureauPanel applicationId={session.applicationId} initial={bureau}/>
          </section>}
          <BorrowerSignout />
        </>
      ) : (
        <>
          <p>
            Your session is missing or expired. Open your secure invitation
            email and verify a new code to resume.
          </p>
          <p>
            Contact your CreditOS representative if your link has expired or was
            revoked.
          </p>
        </>
      )}
    </main>
  );
}
