"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Boxes, CircleDollarSign, Factory, Wrench } from "lucide-react";
import { Button } from "../../components/ui/button";
import { VoiceAnswer } from "./voice-answer";
import { isFundingCandidate, type FundingField } from "./document-proposals";
import type { Candidate } from "../../domain/onboarding/plan";
import type { fundingConversation } from "../../domain/borrower-profile/funding-conversation";

export type Checkpoint = Awaited<ReturnType<typeof fundingConversation>>;
type Field = keyof Checkpoint["answers"];
const questions = {
  purpose: "What’s your next business goal?",
  requestedAmount: "How much do you need?",
  ccStatus: "Do you already use cash credit?",
  limit: "What is your cash-credit limit?",
  outstanding: "How much is currently outstanding?",
};
const choices = {
  purpose: [
    ["Inventory", "Buy inventory", Boxes],
    ["Working capital", "Manage cash flow", CircleDollarSign],
    ["Equipment", "Buy equipment", Wrench],
    ["Other", "Fund another business goal", Factory],
  ],
  ccStatus: [["NONE", "No"], ["EXISTING", "Yes"], ["UNKNOWN", "I’m not sure"]],
} as const;
const evidenceFields: Partial<Record<Field, FundingField>> = {
  requestedAmount: "requested_amount", limit: "cc_limit", outstanding: "cc_outstanding",
};
const amountFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0,
});

export function formatRupees(amount: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return "—";
  const [whole, paise] = amount.split(".");
  return amountFormatter.format(BigInt(whole)) + (paise && Number(paise) !== 0 ? `.${paise.padEnd(2, "0")}` : "");
}

type Command = { action: "CONFIRM"; attested: true } |
  { action: "ANSWER" | "EDIT"; field: Field; value: string; sourceFactId?: string };

export function Financing({ id, voice, startWithVoice, candidates, onSaved, onConfirmed, onIdentity }: {
  id: string; voice: boolean; startWithVoice: boolean; candidates: Candidate[]; onSaved: () => void; onConfirmed: () => void; onIdentity?: () => void;
}) {
  const router = useRouter();
  const endpoint = `/api/borrower/applications/${id}/funding-conversation`;
  const [checkpoint, setCheckpoint] = useState<Checkpoint>();
  const [editing, setEditing] = useState<Field>();
  const [value, setValue] = useState("");
  const [source, setSource] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [attested, setAttested] = useState(false);
  const previewInFlight = useRef<Promise<number | undefined> | null>(null);
  const [voiceOpen, setVoiceOpen] = useState(startWithVoice);

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(endpoint, { signal, cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message ?? "Your saved progress could not be opened.");
    setCheckpoint(result.data);
    setValue(result.data.preview?.value ?? "");
  }, [endpoint]);

  useEffect(() => {
    const request = new AbortController();
    void load(request.signal).catch(() => {
      if (!request.signal.aborted) setMessage("Your saved progress could not be opened.");
    });
    return () => request.abort();
  }, [load]);

  const field = editing ?? checkpoint?.field;
  const proposed = candidates.filter(isFundingCandidate).filter(candidate => candidate.field === (field && evidenceFields[field]));
  const voiceField = field === "purpose" ? "funding_purpose" : field && evidenceFields[field];

  function changeValue(next: string) {
    setValue(next);
    setSource(undefined);
  }

  useEffect(() => {
    if (!checkpoint || !field || !evidenceFields[field] || editing || busy || source ||
      checkpoint.preview?.value === value || !/^\d{1,16}(\.\d{1,2})?$/.test(value) ||
      field === "requestedAmount" && Number(value) <= 0) return;
    const timer = setTimeout(() => {
      if (previewInFlight.current) return;
      const task = (async () => {
        try {
          const response = await fetch(endpoint, {
            method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
            body: JSON.stringify({ action: "PREVIEW", field, value, requestId: crypto.randomUUID(),
              checkpointVersion: checkpoint.version, applicationVersion: checkpoint.applicationVersion }),
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error?.message);
          const version: number = result.data.version;
          setCheckpoint(previous => previous?.version === checkpoint.version
            ? { ...checkpoint, version, preview: { field: field as NonNullable<Checkpoint["preview"]>["field"], value } }
            : previous);
          setMessage("Amount draft saved");
          onSaved();
          return version;
        } catch {
          setMessage("Draft couldn’t be saved. Select Continue to retry.");
          return undefined;
        } finally {
          previewInFlight.current = null;
        }
      })();
      previewInFlight.current = task;
    }, 600);
    return () => clearTimeout(timer);
  }, [busy, checkpoint, editing, endpoint, field, onSaved, source, value]);

  async function save(command: Command) {
    if (!checkpoint || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const checkpointVersion = (await previewInFlight.current) ?? checkpoint.version;
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...command, requestId: crypto.randomUUID(),
          checkpointVersion, applicationVersion: checkpoint.applicationVersion }),
      });
      const result = await response.json();
      if (response.status === 409) await load();
      if (!response.ok) throw new Error(result.error?.message ?? "Your answer could not be saved.");
      if (command.action === "CONFIRM") {
        onConfirmed();
        router.refresh();
        return;
      }
      await load();
      setEditing(undefined);
      changeValue("");
      setAttested(false);
      setMessage("Answer saved");
      onSaved();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Your answer could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  function saveAnswer(next: string) {
    if (field) return save({ action: editing ? "EDIT" : "ANSWER", field, value: next,
      ...(source && next === value ? { sourceFactId: source } : {}) });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (field) void saveAnswer(value);
    else if (attested) void save({ action: "CONFIRM", attested: true });
  }

  if (!checkpoint) return <section><h1>Let’s plan your funding</h1>
    <p role="status">{message || "Opening your saved progress…"}</p>
    {message && <Button onClick={() => void load().catch(() => setMessage("Your saved progress could not be opened."))}>Try again</Button>}
  </section>;

  return <section id="funding" className="ux-task">
    <p className="ux-kicker">Financing</p>
    <h1>{field ? questions[field] : "Review your financing request"}</h1>
    <form onSubmit={submit}>
      {field === "purpose" && <div className="ux-choices">{choices.purpose.map(([key, label, Icon]) =>
        <button key={key} type="button" disabled={busy} aria-pressed={value === key}
          onClick={() => void saveAnswer(key)}><Icon aria-hidden="true" />{label}<ArrowRight aria-hidden="true" /></button>
      )}</div>}
      {field === "ccStatus" && <div className="ux-choices">{choices.ccStatus.map(([key, label]) =>
        <button key={key} type="button" disabled={busy} onClick={() => void saveAnswer(key)}>{label}<ArrowRight aria-hidden="true" /></button>
      )}</div>}
      {field && evidenceFields[field] && <>
        <label className="ux-amount-label">Amount in rupees
          <input inputMode="decimal" maxLength={30} required value={value}
            onChange={event => changeValue(event.target.value)} placeholder="Enter an amount" />
        </label>
        {value && <p className="ux-amount" aria-live="off">{formatRupees(value)}</p>}
        {field === "requestedAmount" && <div className="ux-amount-tools">
          <label>Adjust amount
            <input type="range" min={500000} max={10000000} step={100000} value={Number(value) || 500000}
              aria-valuetext={formatRupees(String(Math.min(10000000, Math.max(500000, Number(value) || 500000))))}
              onChange={event => changeValue(event.target.value)} />
          </label>
          <div className="ux-range-ends"><span>₹5 lakh</span><span>₹1 crore</span></div>
          <div className="ux-chips">{[25, 50, 75].map(lakh =>
            <button key={lakh} type="button" aria-pressed={Number(value) === lakh * 100000}
              onClick={() => changeValue(String(lakh * 100000))}>₹{lakh} lakh</button>)}</div>
        </div>}
        {proposed.length > 0 && <details className="ux-proof">
          <summary>{proposed.length === 1 ? "One suggestion from your documents" : `${proposed.length} suggestions from your documents`}</summary>
          {proposed.map(candidate => <div key={candidate.id}>
            <p>{formatRupees(candidate.value)} · Page {candidate.page}</p><blockquote>{candidate.quote}</blockquote>
            <Button type="button" variant="outline" aria-pressed={source === candidate.id}
              onClick={() => { setValue(candidate.value); setSource(candidate.id); }}>Use this value</Button>
          </div>)}
        </details>}
      </>}
      {voiceField && !editing && voice && <>
        <Button type="button" variant="outline" aria-expanded={voiceOpen} onClick={() => setVoiceOpen(!voiceOpen)}>
          {voiceOpen ? "Hide voice controls" : "Speak your answer"}
        </Button>
        {voiceOpen && <VoiceAnswer id={id} key={voiceField} field={voiceField}
          version={checkpoint.applicationVersion} checkpointVersion={checkpoint.version}
          question={questions[field!]} onAnswer={changeValue} initiallyOpen standalone />}
        {field === "purpose" && value && <p>You said: {value}</p>}
      </>}
      {!field && <>
        <dl className="ux-review-list">
          {(Object.keys(checkpoint.answers) as Field[]).filter(key => checkpoint.answers[key]).map(key =>
            <div key={key}><dt>{questions[key]}</dt><dd>
              {key === "ccStatus" ? choices.ccStatus.find(([option]) => option === checkpoint.answers[key])?.[1]
                : evidenceFields[key] ? formatRupees(checkpoint.answers[key]!) : checkpoint.answers[key]}
              <button type="button" onClick={() => {
                setEditing(key);
                setValue(checkpoint.answers[key] ?? "");
                setSource(evidenceFields[key] ? checkpoint.sourceFacts[evidenceFields[key]] : undefined);
              }}>Change</button>
            </dd></div>
          )}
        </dl>
        {checkpoint.profileReady ? <label className="check-label">
          <input type="checkbox" checked={attested} onChange={event => setAttested(event.target.checked)} />
          I confirm these funding details.
        </label> : <p>Your answers are saved. {onIdentity ? <button type="button" className="ux-inline-link" onClick={onIdentity}>Confirm your business</button> : <a href="#identity">Confirm your business</a>} to finish this step.</p>}
      </>}
      {field && (evidenceFields[field] || field === "purpose" && value) &&
        <Button disabled={busy || !value}>{field === "requestedAmount" && value ? `Continue with ${formatRupees(value)}` : "Continue"}</Button>}
      {!field && checkpoint.profileReady && <Button disabled={busy || !attested}>Confirm financing request</Button>}
      {editing && <Button type="button" variant="ghost" onClick={() => { setEditing(undefined); changeValue(""); }}>Cancel edit</Button>}
    </form>
    <p role="status">{busy ? "Saving…" : message}</p>
  </section>;
}
