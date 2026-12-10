"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { VoiceAnswer } from "./voice-answer";
import { Button } from "../../components/ui/button";
import type { fundingConversation } from "../../domain/borrower-profile/funding-conversation";

type Checkpoint = Awaited<ReturnType<typeof fundingConversation>>;
const questions = {
  purpose: { label: "What will the funding be used for?", choices: [
    ["Inventory", "Inventory"], ["Working capital", "Working capital"],
    ["Equipment", "Equipment"], ["Other", "Other"],
  ] },
  requestedAmount: { label: "How much funding are you requesting (INR)?" },
  ccStatus: { label: "Do you have an existing cash-credit facility?", choices: [
    ["NONE", "No"], ["EXISTING", "Yes"], ["UNKNOWN", "I’m not sure"],
  ] },
  limit: { label: "What is your sanctioned cash-credit limit (INR)?" },
  outstanding: { label: "What is the current cash-credit outstanding (INR)?" },
} as const;

const voiceFields = {
  purpose: "funding_purpose",
  requestedAmount: "requested_amount",
  limit: "cc_limit",
  outstanding: "cc_outstanding",
  ccStatus: null,
} as const;

export function FundingConversation({ id, voiceEnabled, applicationVersion }: { id: string; voiceEnabled: boolean; applicationVersion: number }) {
  const router = useRouter();
  const endpoint = "/api/borrower/applications/" + id + "/funding-conversation";
  const [checkpoint, setCheckpoint] = useState<Checkpoint>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [value, setValue] = useState("");
  const [attested, setAttested] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const load = useCallback(async () => {
    const response = await fetch(endpoint);
    const result = await response.json();
    if (!response.ok) throw Error(result.error?.message ?? "Unable to load your question.");
    setCheckpoint(result.data);
    setValue("");
    setAttested(false);
  }, [endpoint]);

  const checkpointApplicationVersion = checkpoint?.applicationVersion;
  useEffect(() => {
    if (checkpointApplicationVersion === undefined || checkpointApplicationVersion === applicationVersion) return;
    void load().catch(() => setMessage("Unable to refresh your question. Reopen your application to continue."));
  }, [applicationVersion, checkpointApplicationVersion, load]);

  async function open() {
    setBusy(true);
    setMessage("");
    try {
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to load your question.");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (checkpoint) heading.current?.focus();
  }, [checkpoint]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!checkpoint || busy) return;
    const form = new FormData(event.currentTarget);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const payload = action === "RESTART" ? { action } : checkpoint.field
      ? { action: "ANSWER", field: checkpoint.field, value: form.get("value") }
      : { action: "CONFIRM", attested };
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestId: crypto.randomUUID(),
          checkpointVersion: checkpoint.version, applicationVersion: checkpoint.applicationVersion }),
      });
      const result = await response.json();
      if (response.status === 409) await load();
      if (!response.ok) throw Error(result.error?.message ?? "Unable to save your answer.");
      if (payload.action === "CONFIRM") {
        setCheckpoint(undefined);
        setMessage("Funding details confirmed and saved.");
        router.refresh();
      } else {
        await load();
        setMessage("Draft answer saved.");
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to save your answer.");
    } finally {
      setBusy(false);
    }
  }

  const question = checkpoint?.field ? questions[checkpoint.field] : null;
  const voiceField = checkpoint?.field ? voiceFields[checkpoint.field] : null;
  return (
    <section id="guided-funding" className="journey-panel" aria-labelledby="funding-conversation-heading">
      <h2 id="funding-conversation-heading">Funding questions</h2>
      <p>{voiceEnabled ? "Start by voice, or type an answer. Your draft is saved between visits." : "Answer one question at a time. Your draft is saved between visits."}</p>
      {voiceEnabled && !checkpoint && <p><a href="#identity">Enter your business details first</a></p>}
      {checkpoint ? (
        <form onSubmit={submit}>
          <h3 ref={heading} tabIndex={-1}>{question?.label ?? "Review your funding answers"}</h3>
          {voiceEnabled && question && voiceField && <VoiceAnswer
            key={checkpoint.version} id={id} field={voiceField} version={checkpoint.applicationVersion}
            checkpointVersion={checkpoint.version} question={question.label} onAnswer={setValue} initiallyOpen
          />}
          {question ? (
            <label key={checkpoint.field}>
              Your answer
              {"choices" in question ? (
                <select name="value" required value={value} onChange={event => setValue(event.target.value)}>
                  <option value="" disabled>Choose an answer</option>
                  {question.choices.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              ) : <input name="value" inputMode="decimal" maxLength={30} required value={value} onChange={event => setValue(event.target.value)} />}
            </label>
          ) : (
            <>
              <dl>
                <dt>Purpose</dt><dd>{checkpoint.answers.purpose}</dd>
                <dt>Requested amount</dt><dd>INR {checkpoint.answers.requestedAmount}</dd>
                <dt>Cash-credit facility</dt>
                <dd>{questions.ccStatus.choices.find(([value]) => value === checkpoint.answers.ccStatus)?.[1]}</dd>
                {checkpoint.answers.ccStatus === "EXISTING" && <>
                  <dt>Limit</dt><dd>INR {checkpoint.answers.limit}</dd>
                  <dt>Outstanding</dt><dd>INR {checkpoint.answers.outstanding}</dd>
                </>}
              </dl>
              {!checkpoint.profileReady && <p><a href="#identity">Save your business profile</a> to confirm these funding answers.</p>}
              <label className="check-label">
                <input type="checkbox" checked={attested} disabled={!checkpoint.profileReady} onChange={event => setAttested(event.target.checked)} />
                I confirm these funding details.
              </label>
            </>
          )}

          <div className="voice-actions">
            <Button disabled={busy || (!question && (!attested || !checkpoint.profileReady))}>{question ? "Save and continue" : "Confirm funding details"}</Button>
            <Button variant="outline" value="RESTART" formNoValidate disabled={busy}>Start over</Button>
          </div>
        </form>
      ) : <Button type="button" disabled={busy} onClick={() => void open()}>{voiceEnabled ? "Start with voice" : "Open funding questions"}</Button>}
      <p role="status">{message}</p>
    </section>
  );
}
