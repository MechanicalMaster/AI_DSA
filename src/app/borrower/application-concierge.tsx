"use client";

import { useState, type FormEvent } from "react";
import { Button } from "../../components/ui/button";

export function ApplicationConcierge({ applicationId, standalone = false }: { applicationId: string; standalone?: boolean }) {
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState<{ message: string; section: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setAnswer(null);
    try {
      const response = await fetch(`/api/borrower/applications/${applicationId}/concierge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      if (!response.ok) throw new Error();
      setAnswer((await response.json()).data);
    } catch {
      setAnswer({ message: "The concierge is unavailable. Use your progress list or ask the team for help.", section: "assistance" });
    } finally {
      setBusy(false);
    }
  }

  const content = <>
    <form onSubmit={ask}>
      <label>What would you like to know?
        <input value={prompt} onChange={event => setPrompt(event.target.value)} maxLength={240}
          placeholder="What documents do I still need?" required />
      </label>
      <Button type="submit" variant="outline" disabled={busy}>{busy ? "Checking…" : "Ask"}</Button>
    </form>
    <div role="status" aria-live="polite">
      {answer && <><p>{answer.message}</p>{answer.section && <a href={'#' + answer.section}>Go to this step</a>}</>}
    </div>
  </>;
  return standalone ? content : <details className="journey-demo"><summary>Ask about this application</summary>{content}</details>;
}
