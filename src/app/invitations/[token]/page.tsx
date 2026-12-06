import { MailCheck } from "lucide-react";
import { Verification } from "./verify";
export const metadata = {
  title: "CreditOS secure invitation",
  referrer: "no-referrer" as const,
  robots: { index: false, follow: false },
};
export default async function Invitation({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return (
    <main className="verification-workspace">
      <span className="verification-icon">
        <MailCheck size={24} aria-hidden="true" />
      </span>
      <p className="eyebrow">Private invitation · Synthetic demo</p>
      <h1>Verify your invitation email</h1>
      <p>
        Your application details remain private until email verification.
        Invitation links expire after seventy-two hours and can be revoked.
      </p>
      <Verification token={(await params).token} />
      <p>
        <a href="/borrower">Resume a verified application</a>
      </p>
    </main>
  );
}
