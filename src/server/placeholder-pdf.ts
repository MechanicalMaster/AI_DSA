import { chromium } from "playwright";

function escape(value: string) {
  return value.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export async function placeholderPdf(app: { id: string; name: string; state: string; version: number }) {
  const browser = await chromium.launch({ channel: process.env.PDF_BROWSER_CHANNEL, headless: true });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route("**/*", route => route.abort());
    await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8">
      <title>CreditOS placeholder</title>
      <style>
      @page { size: A4; margin: 22mm; }
      body { font: 12pt Arial, sans-serif; color: #17364b; }
      h1 { font-size: 24pt; } p, dd { overflow-wrap: anywhere; }
      dt { font-weight: bold; margin-top: 14px; } dd { margin: 4px 0 0; }
      .notice { border: 1px solid #17364b; padding: 14px; margin-top: 24px; }
      </style><body>
      <p>SYNTHETIC DEMO</p><h1>Application placeholder</h1>
      <dl><dt>Business</dt><dd>${escape(app.name)}</dd>
      <dt>Application ID</dt><dd>${escape(app.id)}</dd>
      <dt>State</dt><dd>${escape(app.state)}</dd>
      <dt>Version</dt><dd>${app.version}</dd></dl>
      <p class="notice">PLACEHOLDER - Assessment and approvals pending.</p>
      <p>Financial analysis, policy evaluation and CAM review are outstanding.</p>
      </body></html>`);
    return await page.pdf({ format: "A4", printBackground: true });
  } finally { await browser.close(); }
}
