"use client";
import { Button } from "../../../components/ui/button";
import { useState } from "react";
export function Verification({ token }: { token: string }) {
  const [challenge, setChallenge] = useState<string | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  async function requestCode() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        "/api/invitations/" + encodeURIComponent(token) + "/otp",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId: crypto.randomUUID() }),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw new Error(result.error?.message ?? "Unable to request a code.");
      setChallenge(result.data.challengeId);
      setMessage(result.data.message);
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Unable to request a code.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p>
        Request a single-use code at the confirmed email address associated with
        your invitation. Codes expire in ten minutes. Never share a code by
        phone.
      </p>
      <Button disabled={busy} onClick={requestCode}>
        {challenge ? "Request a new code" : "Send verification code"}
      </Button>
      {challenge && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setMessage("");
            const form = new FormData(e.currentTarget);
            try {
              const response = await fetch(
                "/api/invitations/" + encodeURIComponent(token) + "/verify",
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    challengeId: challenge,
                    code: String(form.get("code")),
                    onboardingConsent: form.get("consent") === "on",
                  }),
                },
              );
              const result = await response.json();
              if (!response.ok)
                throw new Error(result.error?.message ?? "Unable to verify.");
              window.location.assign("/borrower");
            } catch (error) {
              setMessage(
                error instanceof Error ? error.message : "Unable to verify.",
              );
              setBusy(false);
            }
          }}
        >
          <p>
            <label>
              Email verification code{" "}
              <input
                name="code"
                required
                pattern="[0-9]{6}"
                inputMode="numeric"
                autoComplete="one-time-code"
                minLength={6}
                maxLength={6}
              />
            </label>
          </p>
          <p>
            <label>
              <input type="checkbox" name="consent" required />I consent to
              online onboarding for this synthetic application.
            </label>
          </p>
          <Button disabled={busy}>Verify email and continue</Button>
        </form>
      )}
      {message && <p role="status">{message}</p>}
    </>
  );
}
