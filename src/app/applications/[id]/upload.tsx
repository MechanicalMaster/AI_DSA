"use client";
import { uploadResponse } from "../../../domain/diagnostics/upload-response";
import { Button } from "../../../components/ui/button";
import { UploadCloud } from "lucide-react";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function Upload({ applicationId,declaredType,replacesId,label }: { applicationId: string;declaredType?:string;replacesId?:string;label?:string }) {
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
        let requestId="";
        try {
          requestId=crypto.randomUUID();
          const response = await fetch(
            "/api/applications/" + applicationId + "/documents",
            {
              method: "POST",
              body: new FormData(form),
              headers: { "Idempotency-Key": crypto.randomUUID(),"X-Request-ID":requestId },
            },
          );
          const result=await uploadResponse(response,requestId);
          setMessage(result.message);
          if(result.ok) {
            form.reset();
            router.refresh();
          }
        } catch {
          setMessage(requestId?"No upload response was received. Check your connection and retry. Reference: "+requestId+".":"Open the HTTPS demo or localhost to upload securely.");
        } finally {
          setBusy(false);
        }
      }}
    >
      {declaredType&&<input type="hidden" name="documentType" value={declaredType}/>}
      {replacesId&&<input type="hidden" name="replaces_id" value={replacesId}/>}
      <label>
        {label??(declaredType?declaredType+" PDF":"PDF document")}{" "}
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
        {busy ? "Uploading…" : replacesId?"Replace PDF":"Upload PDF"}
      </Button>
      <p role="status">{message}</p>
    </form>
  );
}
