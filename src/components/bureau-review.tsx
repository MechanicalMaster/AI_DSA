"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import type { bureauReviewData } from "../domain/bureau/review";
import { rupees } from "../domain/bureau/report";
import { Button } from "./ui/button";

type Assessment = Awaited<ReturnType<typeof bureauReviewData>>;
export function BureauReviewPanel({ id, version, data }: { id: string; version: number; data: Assessment }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const path = "/applications/" + id + "/bureau";
  function refs(ids: string[]) {
    return ids.filter(Boolean).map((evidenceId, i) => <a key={evidenceId} href={data.sourceLinks[evidenceId] ?? `${path}/evidence/${evidenceId}`}>Source {i + 1} </a>);
  }

  async function review(event: FormEvent<HTMLFormElement>, subject: object) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const disposition = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api" + path, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...subject, disposition, reason: form.get("reason"), expectedVersion: version, requestId: crypto.randomUUID() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message ?? "Review could not be saved.");
      router.refresh();
      setMessage("Review saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Review could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="workspace-panel">
    <h2>Bureau review</h2>
    <Button type="button" variant="outline" onClick={() => router.refresh()}>Refresh assessment</Button>
    <p role="status">{message}</p>
    {!data.reports.length && <p>Current reports will appear when retrieval or PDF processing completes.</p>}
    {data.reports.map(item => <article className="journey-file" key={item.id}>
      <h3>{item.report.type === "CONSUMER" ? "Consumer" : "Commercial"} · {item.report.id}</h3>
      <p>{item.held ? "On hold" : item.reviewed ? "Reviewed" : "Review required"} · {item.report.asOf} · {refs([item.evidence.report])}</p>
      <form onSubmit={event => void review(event, { action: "REVIEW", reportId: item.id })}>
        <label>Review reason<textarea name="reason" required minLength={10} maxLength={1000}/></label>
        <Button type="submit" value="REVIEWED" disabled={busy}>Mark reviewed</Button>
        <Button type="submit" value="HOLD" variant="outline" disabled={busy}>Hold report</Button>
      </form>
    </article>)}
    {!!data.reports.length && <>
      <h3>Reviewed exposure</h3>
      <dl className="borrower-answer-grid">
        <div><dt>Business outstanding (INR)</dt><dd>{rupees(data.exposures.businessOutstanding)}</dd></div>
        <div><dt>Personal outstanding (INR)</dt><dd>{rupees(data.exposures.personalOutstanding)}</dd></div>
        <div><dt>Guarantee limits (INR)</dt><dd>{rupees(data.exposures.guaranteedLimit)}</dd></div>
        <div><dt>Reconciled outstanding (INR)</dt><dd>{rupees(data.exposures.uniqueOutstanding)}</dd></div>
        <div><dt>Reconciled overdue (INR)</dt><dd>{rupees(data.exposures.overdue)}</dd></div>
      </dl>
      {data.links.map(link => <article key={link.basis} className="journey-file">
        <h3>{link.lender} · {link.account}</h3>
        <p>{link.disposition ?? "Possible overlap"} · {refs(link.sourceIds)}</p>
        {!link.amountsAgree && <p>The outstanding amounts differ. Review both sources.</p>}
        {link.reviewable && <form onSubmit={event => void review(event, { action: "LINK", basis: link.basis })}>
          <label>Facility review reason<textarea name="reason" required minLength={10} maxLength={1000}/></label>
          <Button type="submit" value="LINKED" disabled={busy || !link.amountsAgree}>Link same facility</Button>
          <Button type="submit" value="DISTINCT" variant="outline" disabled={busy}>Keep separate</Button>
        </form>}
      </article>)}
      <h3>Credit observations</h3>
      {data.findings.length ? <ul>{data.findings.map((finding, i) => <li key={i}>{finding.text} {refs(finding.evidenceIds)}</li>)}</ul> :
        <p>No material observations were identified in the available reports.</p>}
    </>}
  </section>;
}
