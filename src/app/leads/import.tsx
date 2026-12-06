"use client";
import { Button } from "../../components/ui/button";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { previewLeads } from "../../domain/leads/service";
import { headers } from "../../domain/leads/columns";
export function ImportLeads() {
  const [preview, setPreview] = useState<Awaited<
      ReturnType<typeof previewLeads>
    > | null>(null),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <section className="import-panel">
      <h2>Import XLSX</h2>
      <p>
        One worksheet; exact headers: {headers.join(", ")}. Blank contacts are
        accepted as non-dialable. Literal text only, at most 1000 rows and 2 MB.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setPreview(null);
          setMessage("");
          try {
            const response = await fetch("/api/leads/import/preview", {
                method: "POST",
                body: new FormData(e.currentTarget),
              }),
              result = await response.json();
            if (!response.ok)
              throw new Error(result.error?.message ?? "Preview failed.");
            setPreview(result.data);
          } catch (error) {
            setMessage(
              error instanceof Error ? error.message : "Preview failed.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Lead workbook{" "}
          <input
            type="file"
            name="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            required
          />
        </label>{" "}
        <Button disabled={busy}>Preview import</Button>
      </form>
      {preview && (
        <>
          <p role="status">
            Preview: {preview.valid} new valid rows, {preview.duplicates}{" "}
            duplicates, {preview.invalid} invalid rows. No records have been
            imported by this preview.
          </p>
          <div style={{ overflowX: "auto" }}>
            <table tabIndex={0} aria-label="Lead import preview">
              <thead>
                <tr>
                  <th>Row</th>
                  {headers.map((h) => (
                    <th key={h}>{h}</th>
                  ))}
                  <th>Validation</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.row}>
                    <th>{r.row}</th>
                    {r.raw.map((v, i) => (
                      <td
                        key={i}
                        style={{ padding: 8, borderBottom: "1px solid #ccc" }}
                      >
                        {v === null
                          ? "Blank"
                          : typeof v === "string"
                            ? v
                            : v.type + ": " + v.value}
                      </td>
                    ))}
                    <td>
                      {r.errors.join(" ") ||
                        r.reason ||
                        (r.data?.phone
                          ? "Ready to import; no outreach permission granted"
                          : "Ready to import; not dialable (blank phone)")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            disabled={
              busy || !preview.rows.some((r) => r.data && !r.errors.length)
            }
            onClick={async () => {
              setBusy(true);
              try {
                const response = await fetch("/api/leads/import/commit", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                      previewToken: preview.previewToken,
                      requestId: crypto.randomUUID(),
                    }),
                  }),
                  result = await response.json();
                if (!response.ok)
                  throw new Error(result.error?.message ?? "Import failed.");
                setMessage(
                  `Imported ${result.data.imported}; skipped ${result.data.skipped}; invalid ${result.data.invalid}.`,
                );
                setPreview(null);
                router.refresh();
              } catch (error) {
                setMessage(
                  error instanceof Error ? error.message : "Import failed.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            Commit valid rows
          </Button>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
