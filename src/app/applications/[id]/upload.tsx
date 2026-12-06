"use client";
import { Button } from "../../../components/ui/button";
import { UploadCloud } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function Upload({ applicationId }: { applicationId: string }) {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        setBusy(true);
        setMessage("");
        try {
          const response = await fetch(
            "/api/applications/" + applicationId + "/documents",
            {
              method: "POST",
              body: new FormData(form),
              headers: { "Idempotency-Key": crypto.randomUUID() },
            },
          );
          const result = await response.json();
          setMessage(
            response.ok
              ? result.data.duplicate
                ? "This PDF is already on the case."
                : "Uploaded to private quarantine. Scanning is pending."
              : result.error.message,
          );
          if (response.ok) {
            form.reset();
            router.refresh();
          }
        } catch {
          setMessage("Upload failed. Please retry.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        PDF document{" "}
        <input
          name="file"
          type="file"
          accept=".pdf,application/pdf"
          required
          disabled={busy}
        />
      </label>
      <Button disabled={busy}>
        <UploadCloud size={16} aria-hidden="true" />
        {busy ? "Uploading…" : "Upload PDF"}
      </Button>
      <p role="status">{message}</p>
    </form>
  );
}
