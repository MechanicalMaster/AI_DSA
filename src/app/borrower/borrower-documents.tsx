"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpFromLine, Check, FileText } from "lucide-react";
import { Button } from "../../components/ui/button";
import type { readBorrowerProfile } from "../../domain/borrower-profile/service";
import { isFundingCandidate } from "./document-proposals";

export type BorrowerData = Awaited<ReturnType<typeof readBorrowerProfile>>;
export const documentLabels: Record<string, string> = {
  FINANCIALS: "Financial statements", BANK: "Bank statements", GST: "GST returns",
  COMPOSITE: "Combined PDF", UNKNOWN: "Business document",
};

function needsTeamCheck(document: BorrowerData["intake"]["documents"][number]) {
  return document.status === "REJECTED" || document.status === "MANUAL_REVIEW" || document.extraction_status === "MANUAL_REVIEW";
}

export function BorrowerDocuments({ id, data }: { id: string; data: BorrowerData }) {
  const router = useRouter();
  const picker = useRef<HTMLInputElement>(null);
  const inFlight = useRef(false);
  const [dropping, setDropping] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notices, setNotices] = useState<{ name: string; message: string; id?: string }[]>([]);
  const [replaces, setReplaces] = useState<string>();
  const validTypes = new Set(data.intake.types.filter(type => type.processed &&
    !data.intake.issues.some(issue => data.intake.documents.some(doc => doc.id === issue.documentId && doc.type === type.type)))
    .map(type => type.type));
  const suggestions = data.candidates.filter(isFundingCandidate).filter(candidate => data.legacy[candidate.field] !== candidate.value).length;

  function categoryStatus(type: BorrowerData["intake"]["types"][number]) {
    if (type.type === "BANK" && data.intake.bankMonths !== null) {
      const remaining = 6 - data.intake.bankMonths;
      return `${data.intake.bankMonths} consecutive months found${remaining > 0 ? ` · ${remaining} more needed for initial review` : ""}`;
    }
    if (validTypes.has(type.type)) return "Identified";
    if (data.intake.documents.some(document => (document.type === "UNKNOWN" ? document.declared_type : document.type) === type.type &&
        (needsTeamCheck(document) || data.intake.issues.some(issue => document.id === issue.documentId)))) return "Needs a check";
    return data.intake.pending ? "Checking documents" : "Still needed";
  }

  async function upload(files: File[], replacement?: string) {
    if (!files.length || inFlight.current || !data.editable) return;
    inFlight.current = true;
    setBusy(true);
    setReplaces(undefined);
    setNotices([]);
    try {
      for (const file of files) {
        try {
          const form = new FormData();
          form.set("file", file);
          if (replacement) form.set("replaces_id", replacement);
          const requestId = crypto.randomUUID();
          const response = await fetch(`/api/applications/${id}/documents`, {
            method: "POST", body: form, headers: { "Idempotency-Key": requestId, "X-Request-ID": requestId },
          });
          const result = await response.json();
          if (!response.ok || !result.data?.id) throw new Error(result.error?.message ?? "Couldn’t add this file. Please try again.");
          setNotices(previous => [...previous, { name: file.name, id: result.data.id,
            message: result.data.duplicate ? "Already added" : "Received, checking your document" }]);
        } catch (error) {
          setNotices(previous => [...previous, { name: file.name,
            message: error instanceof Error ? error.message : "Couldn’t add this file. Please try again." }]);
        }
      }
    } finally {
      if (picker.current) picker.current.value = "";
      inFlight.current = false;
      setBusy(false);
      router.refresh();
    }
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDropping(false);
    if (!replaces) void upload(Array.from(event.dataTransfer.files));
  }

  return <section id="documents" className="ux-task">
    <p className="ux-kicker">Documents</p>
    <h1>Leave the paperwork to us.</h1>
    <p>Add your business PDFs. We’ll identify the documents and show you what’s still needed.</p>
    {data.editable && <>
      <input ref={picker} type="file" hidden aria-label="Business PDFs" disabled={busy}
        accept=".pdf,application/pdf" multiple={!replaces}
        onChange={event => void upload(Array.from(event.target.files ?? []), replaces)} />
      <div className="ux-drop" data-active={dropping} onDragOver={event => { event.preventDefault(); setDropping(true); }}
        onDragLeave={() => setDropping(false)} onDrop={drop}>
        <ArrowUpFromLine size={24} aria-hidden="true" />
        <h2>{replaces ? "Add a corrected copy" : "Drop your files here"}</h2>
        <p>Searchable PDFs · up to 20 MB and 100 pages each</p>
        <Button type="button" disabled={busy} onClick={() => picker.current?.click()}>{busy ? "Adding documents…" : "Choose documents"}</Button>
        {replaces && <Button type="button" variant="ghost" onClick={() => setReplaces(undefined)}>Cancel replacement</Button>}
      </div>
    </>}
    <ul className="ux-file-notices" aria-live="polite">
      {notices.filter(notice => !data.intake.documents.some(document => document.id === notice.id)).map((notice, index) =>
        <li key={index}><strong>{notice.name}</strong> · {notice.message}</li>)}
    </ul>
    <div className="ux-section-title"><h2>What we’ve found</h2><span>{validTypes.size} of {data.intake.types.length} ready</span></div>
    <ul className="ux-rows">{data.intake.types.map(type => <li key={type.type}>
      {validTypes.has(type.type) ? <Check aria-hidden="true" /> : <FileText aria-hidden="true" />}
      <div><strong>{documentLabels[type.type]}</strong><small>{categoryStatus(type)}</small></div>
    </li>)}</ul>
    <div aria-live="polite">
      {data.intake.issues.map(issue => <p key={issue.code + issue.documentId}>{issue.message}</p>)}
      {suggestions > 0 && <p className="ux-callout"><strong>{suggestions} {suggestions === 1 ? "suggestion" : "suggestions"} from your documents.</strong>
        {" "}<a href="#funding">Review in financing</a></p>}
    </div>
    {data.intake.documents.filter(document => !document.parent_id && document.type !== "BUREAU").length > 0 && <details className="ux-proof" open={notices.some(notice => notice.id) || undefined}>
      <summary>Your uploaded files</summary>
      {data.intake.documents.filter(document => !document.parent_id && document.type !== "BUREAU").map(document => {
        const parts = data.intake.documents.filter(child => child.parent_id === document.id);
        const files = parts.length ? parts : [document];
        const parsed = files.filter(file => file.extraction_status === "PARSED");
        const held = files.some(needsTeamCheck);
        const fields = parsed.reduce((total, file) => total + Number(file.fact_count ?? 0), 0);
        return <div key={document.id} className="ux-uploaded">
          <strong>{notices.find(notice => notice.id === document.id)?.name ?? documentLabels[document.type] ?? "Business document"}</strong>
          <p>{held ? "Needs a team check" : parsed.length === files.length ? "Processed" : "Checking document"}</p>
          {parsed.length > 0 && <p>{[...new Set(parsed.map(file => documentLabels[file.type]).filter(Boolean))].join(", ")}
            {fields > 0 && ` · ${fields} details identified`}</p>}
          {data.editable && <Button type="button" variant="outline" disabled={busy} onClick={() => {
            setReplaces(document.id);
            picker.current?.parentElement?.scrollIntoView({ block: "start" });
          }}>Replace this PDF</Button>}
        </div>;
      })}
    </details>}
    <a className="ux-text-link" href="#assistance">Ask about uploading with your accountant</a>
  </section>;
}
