"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Upload } from "../app/applications/[id]/upload";
import { Button } from "./ui/button";
import { bureauScenarios, rupees } from "../domain/bureau/report";
import type { staffBureau } from "../domain/bureau/service";

type Data = Awaited<ReturnType<typeof staffBureau>>;
type Subject = Data["subjects"][number];
const statusNames: Record<string, string> = {
  GRANTED: "Granted", REVOKED: "Withdrawn", EXPIRED: "Expired", NEEDED: "Needed",
  QUEUED: "Queued", RUNNING: "Processing", SUCCEEDED: "Report available",
  NO_HIT: "No match found", FAILED: "Held for review", TIMED_OUT: "Timed out", CANCELLED: "Cancelled",
};

export function BureauPanel({ applicationId, initial, staff = false }: { applicationId: string; initial: Data; staff?: boolean }) {
  const [data, setData] = useState(initial);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const endpoint = `/api/${staff ? "" : "borrower/"}applications/${applicationId}/bureau`;
  const refresh = useCallback(async () => {
    const response = await fetch(endpoint, staff ? {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "STATUS" }),
    } : { cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error?.message || "Bureau status unavailable.");
    setData(result.data);
  }, [endpoint, staff]);

  const pending = data.subjects.some(subject => subject.requestState === "QUEUED" || subject.requestState === "RUNNING");
  useEffect(() => {
    if (!pending) return;
    const timer = setInterval(() => void refresh().catch(() => setMessage("Bureau status is temporarily unavailable.")), 2000);
    return () => clearInterval(timer);
  }, [pending, refresh]);

  async function command(event: FormEvent<HTMLFormElement>, subject: Subject) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const action = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value");
    const base = { subject: subject.key, type: subject.type, expectedVersion: data.version, requestId: crypto.randomUUID() };
    const payload = staff
      ? action === "CANCEL" ? { action, requestId: subject.requestId }
        : { action: "REQUEST", ...base, consentId: subject.consentId, scenario: form.get("scenario") }
      : { ...base, confirmed: form.get("confirmed") === "on", granted: action !== "REVOKE", allowDisclosure: form.get("allowDisclosure") === "on",
        ...(subject.roles.includes("PARTNER") ? { subjectCredential: form.get("subjectCredential") } : {}) };
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || "Could not save this change.");
      await refresh();
      setMessage("Bureau status updated.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save this change.");
      await refresh().catch(() => {});
    } finally {
      setBusy(false);
    }
  }

  return <>
    <p>Synthetic demo reports for application credit review.</p>
    <Button type="button" variant="outline" onClick={() => void refresh().catch(() => setMessage("Bureau status is temporarily unavailable."))}>Refresh bureau status</Button>
    <p role="status">{message}</p>
    {staff && <Upload applicationId={applicationId} label="Synthetic bureau PDF" declaredType="BUREAU"/>}
    {!data.subjects.length && <p>Save the synthetic business profile to see its report subjects.</p>}
    {data.subjects.map(subject => <article key={subject.key} className="journey-file">
      <h3>{subject.type === "COMMERCIAL" ? "Commercial" : "Consumer"} · {subject.name}</h3>
      <p>Permission · {statusNames[subject.consent]}{subject.consent === "GRANTED" && subject.expiresAt &&
        ` through ${new Date(subject.expiresAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" })}`}</p>
      {subject.requestState && <p>Request · {statusNames[subject.requestState]}</p>}
      {staff && subject.issue && <p>{subject.issue.replaceAll("_", " ")}</p>}
      {staff && subject.report && <>
        <ReportView report={subject.report}/>
        <a href={`${endpoint}?report=${subject.reportId}`}>Download synthetic report PDF</a>
      </>}
      {(!staff || subject.consent === "GRANTED") && <form onSubmit={event => void command(event, subject)}>
        {staff ? <>
          {subject.requestState === "QUEUED" || subject.requestState === "RUNNING" ?
            <Button type="submit" value="CANCEL" variant="outline" disabled={busy}>Cancel request</Button> :
            <><label>Mock scenario<select name="scenario">
              {bureauScenarios.filter(s => s !== "COMMERCIAL_RANK_7" || subject.type === "COMMERCIAL")
                .filter(s => s !== "CONSUMER_SCORE_650" || subject.type === "CONSUMER")
                .map(option => <option key={option} value={option}>{option.replaceAll("_", " ")}</option>)}
            </select></label><Button type="submit" disabled={busy}>Request {subject.type.toLowerCase()} report</Button></>}
        </> : <>
          {subject.roles.includes("PARTNER") && <label>Separate credential for {subject.name}
            <input name="subjectCredential" type="password" autoComplete="off" required maxLength={128}/>
          </label>}
          <label><input name="confirmed" type="checkbox" required/> {subject.consent === "GRANTED" ?
            "I confirm that I am withdrawing this permission." : subject.type === "COMMERCIAL" ?
            "I am authorized to grant this business permission for synthetic credit review." :
            "I am the named individual and grant permission for this synthetic credit review."}</label>
          {subject.consent === "GRANTED" ?
            <p>Permission for approved lender summaries · {subject.shareAllowed ? "Granted" : "Not granted"}</p> :
            <label><input type="checkbox" name="allowDisclosure"/> Allow this subject’s synthetic summary in an expressly approved demo lender CAM.</label>}
          {subject.consent === "GRANTED"
            ? <Button type="submit" value="REVOKE" variant="outline" disabled={busy}>Withdraw permission</Button>
            : <Button type="submit" value="GRANT" disabled={busy}>Grant {subject.type.toLowerCase()} permission</Button>}
        </>}
      </form>}
    </article>)}
  </>;
}

function ReportView({ report }: { report: NonNullable<Subject["report"]> }) {
  return <details>
    <summary>Synthetic report · {report.asOf} · {report.coverage.replaceAll("_", " ")}</summary>
    <p>{report.type === "CONSUMER" ? `Score ${report.score ?? "Unknown"} on scale 300–900`
      : `Rank ${report.rank ?? "Unknown"} on scale 1–10, lower is better`}</p>
    <p>{report.model} · {report.id}</p>
    {report.facilities.map(row => <p key={row.lender + row.account}>{row.lender} · {row.account} · {row.role.replaceAll("_", " ")}
      {" · Limit INR " + rupees(row.limitPaise) + " · Outstanding INR " + rupees(row.outstandingPaise)
        + " · Overdue INR " + rupees(row.overduePaise)} · DPD {row.dpd.join(", ") || "Unknown"} · {row.status}</p>)}
    {report.inquiries.map((row, index) => <p key={index}>Inquiry · {row.date} · {row.product.replaceAll("-", " ")}</p>)}
  </details>;
}
