"use client";
import { Button } from "../../../../components/ui/button";
import { useState } from "react";
export function Command({
  path,
  body,
  label,
  fields,
  variant = "default",
}: {
  path: string;
  body: Record<string, unknown>;
  label: string;
  variant?: "default" | "outline";
  fields?: {
    key: string;
    label: string;
    value?: string;
    checkbox?: boolean;
    multiline?: boolean;
  }[];
}) {
  const [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <form
      className={fields?.length ? "command-form" : "command-form command-inline"}
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const form = new FormData(e.currentTarget);
        try {
          const values: Record<string, unknown> = {
            ...body,
            requestId: crypto.randomUUID(),
          };
          for (const f of fields ?? [])
            values[f.key] = f.checkbox
              ? form.get(f.key) === "on"
              : String(form.get(f.key) ?? "");
          if (typeof values.sections === "string")
            values.sections = JSON.parse(values.sections);
          const response = await fetch(path, {
            method:
              label === "Save narrative as new revision" ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(values),
          });
          const result = await response.json();
          if (!response.ok)
            throw new Error(result.error?.message ?? "Action failed");
          window.location.reload();
        } catch (error) {
          setMessage(error instanceof Error ? error.message : "Action failed");
          setBusy(false);
        }
      }}
    >
      {(fields ?? []).map((f) => (
        <p key={f.key}>
          <label>
            {f.checkbox ? (
              <>
                <input type="checkbox" name={f.key} />
                {f.label}
              </>
            ) : (
              <>
                {f.label}
                {f.multiline ? (
                  <textarea
                    name={f.key}
                    defaultValue={f.value}
                    required
                    rows={4}
                    style={{ width: "100%" }}
                  />
                ) : (
                  <input
                    name={f.key}
                    defaultValue={f.value}
                    required
                    minLength={["recipient", "email"].includes(f.key) ? 3 : 10}
                  />
                )}
              </>
            )}
          </label>
        </p>
      ))}
      <Button variant={variant} disabled={busy}>{busy ? "Working…" : label}</Button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}

import type { Narrative, EvidenceRef } from "../../../../domain/cam/schema";
export function NarrativeEditor({
  path,
  body,
  initial,
  evidence,
}: {
  path: string;
  body: Record<string, unknown>;
  initial: Narrative;
  evidence: EvidenceRef[];
}) {
  const [narrative, setNarrative] = useState(initial),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  function update(
    section: number,
    claim: number,
    change: Partial<Narrative["sections"][number]["claims"][number]>,
  ) {
    setNarrative((current) => {
      const next = structuredClone(current);
      Object.assign(next.sections[section].claims[claim], change);
      return next;
    });
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          const response = await fetch(path, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...body,
              requestId: crypto.randomUUID(),
              sections: narrative,
            }),
          });
          const result = await response.json();
          if (!response.ok)
            throw new Error(result.error?.message ?? "Revision failed");
          window.location.reload();
        } catch (error) {
          setMessage(
            error instanceof Error ? error.message : "Revision failed",
          );
          setBusy(false);
        }
      }}
    >
      {narrative.sections.map((section, i) => (
        <fieldset key={section.key} style={{ margin: "16px 0" }}>
          <legend>{section.key.replaceAll("_", " ")}</legend>
          {section.claims.map((claim, j) => (
            <div key={j}>
              <p>
                <label>
                  {section.key.replaceAll("_", " ")} claim {j + 1}
                  <textarea
                    aria-label={
                      section.key.replaceAll("_", " ") + " claim " + (j + 1)
                    }
                    required
                    minLength={10}
                    maxLength={1200}
                    rows={4}
                    style={{ width: "100%" }}
                    value={claim.text}
                    onChange={(e) => update(i, j, { text: e.target.value })}
                  />
                </label>
              </p>
              <p>
                <label>
                  Claim basis{" "}
                  <select
                    value={claim.kind}
                    onChange={(e) =>
                      update(i, j, {
                        kind: e.target.value as "SOURCE" | "INFERENCE",
                      })
                    }
                  >
                    <option value="INFERENCE">Unverified inference</option>
                    <option value="SOURCE">Exact source quotation</option>
                  </select>
                </label>
              </p>
              <p>
                <label>
                  Supporting evidence{" "}
                  <select
                    multiple
                    value={claim.evidenceIds}
                    onChange={(e) =>
                      update(i, j, {
                        evidenceIds: Array.from(
                          e.target.selectedOptions,
                          (o) => o.value,
                        ),
                      })
                    }
                    style={{ width: "100%", maxWidth: 900 }}
                  >
                    {evidence.map((ref) => (
                      <option key={ref.id} value={ref.id}>
                        Page {ref.page} · {ref.quote.slice(0, 160)} ·{" "}
                        {ref.documentId.slice(0, 8)}
                      </option>
                    ))}
                  </select>
                </label>
              </p>
            </div>
          ))}
        </fieldset>
      ))}
      <Button disabled={busy}>
        {busy ? "Saving…" : "Save narrative as new revision"}
      </Button>
      {message && <p role="alert">{message}</p>}
    </form>
  );
}
