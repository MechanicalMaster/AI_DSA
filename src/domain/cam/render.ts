import type { BureauPolicySnapshot } from "../bureau/policy";
import { rupees } from "../bureau/report";
import { chromium } from "playwright";
import type { CamContext } from "./context";
import { Narrative } from "./schema";
const escape = (v: unknown) =>
  String(v ?? "Unknown").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const table = (heads: string[], rows: unknown[][]) =>
  `<table><thead><tr>${heads.map((h) => `<th>${escape(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${escape(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
export type RenderableCam = Omit<CamContext,"policy"> & {
  bureau?: BureauPolicySnapshot;
  policy:{lender:string;version:number;terms:{annual_rate_pct:number|string;tenor_days:number;
    processing_fee_pct?:string;fixed_fee_inr?:string;repayment?:string;collateral?:string};
    result:{results:{id:string;field:string;op:string;threshold:unknown;observed:unknown;result:string}[]}};
};
export function camHtml(
  c: RenderableCam,
  n: Narrative,
  revision: number,
  signoff: { actorId: string; creditApprovalId: string },
) {
  const fact = (key: string) =>
    c.input.facts.find((f) => f.key === key && f.period === "CURRENT")?.value ??
    "Unknown";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  @page{size:A4;margin:19mm 16mm 20mm}body{font:10px Arial,sans-serif;color:#172338;line-height:1.5}h1{font-size:23px}h2{font-size:15px;margin-top:24px;border-bottom:1px solid #ccd5df;padding-bottom:6px}h3{font-size:12px}p,td{overflow-wrap:anywhere}table{width:100%;border-collapse:collapse;margin:10px 0;font-size:9px}th,td{border-bottom:1px solid #dce2ea;padding:6px;text-align:left;vertical-align:top}th{background:#edf2f7}thead{display:table-header-group}tr{break-inside:avoid}.banner{font-weight:bold;color:#8b3518}section{margin:12px 0}.ref{color:#53647b;font-size:8px}.appendix{break-before:page}.appendix section{break-inside:avoid}h2{break-after:avoid}</style></head><body>
  <p class="banner">SYNTHETIC DEMO / DSA draft for independent lender review</p><h1>Credit appraisal memorandum</h1>
  <p>Application ${escape(c.applicationId)} | CAM v${revision} | ${escape(c.borrower)}</p>
  <p>Purpose: inventory finance. Requested INR ${escape(fact("requested_amount"))}; recommended INR ${escape(c.metrics.recommendation.amount)}. All amounts below are INR; ratios are fractions or multiples as labelled.</p>
  <p>Mode: ${escape(process.env.MODE === "live" ? "live" : "replay")} | Analysis ${escape(c.analysisId)} | Policy ${escape(c.policy.lender)} v${c.policy.version}</p>
  ${n.sections
    .map(
      (s) =>
        `<section><h2>${escape(s.key.replaceAll("_", " "))}</h2>${s.claims
          .map(
            (claim) =>
              `<p><b>${claim.kind === "INFERENCE" ? "Analyst/model inference (unverified)" : "Source quotation"}:</b> ${escape(claim.text)}</p><p class="ref">${claim.evidenceIds
                .map((id) => {
                  const e = c.evidence.find((e) => e.id === id)!;
                  return `Evidence ${escape(id)}, document ${escape(e.documentId)}, page ${e.page}`;
                })
                .join("; ")}</p>`,
          )
          .join("")}</section>`,
    )
    .join("")}
  <h2>Business and existing facility</h2>${table(
    ["Item", "Reviewed value"],
    [
      ["Constitution", fact("constitution")],
      ["Category", fact("category")],
      ["Vintage (years)", fact("vintage_years")],
      ["CC limit INR", fact("cc_limit")],
      ["Verified available headroom INR", c.metrics.recommendation.headroom],
      ["Reserve INR", c.input.assumptions?.minimumReserve],
    ],
  )}
  <h2>Financial spread</h2>${table(
    [
      "Item",
      c.metrics.priorPeriod ?? "Prior",
      c.metrics.currentPeriod ?? "Current",
    ],
    c.metrics.spread.map((r) => [r.key, r.prior, r.current]),
  )}
  <h2>Five financial ratios</h2>${table(["Metric", "Fraction / multiple"], Object.entries(c.metrics.ratios))}
  <h2>GST reconciliation</h2>${table(["Period", "Raw difference INR", "Raw variance fraction", "Status"], [[c.assessment?.period, c.assessment?.amount, c.assessment?.fraction, c.assessment?.status]])}
  ${table(
    ["Accepted explanation", "Adjustment INR", "Residual INR", "Evidence"],
    c.resolutions
      .filter((r) => r.basis_hash === c.assessment?.basisHash)
      .map((r) => [r.reason+(r.resolution_method==='COMMENT'?' (analyst comment; variance acknowledged, not numerically reconciled)':''), r.adjustment_inr??'Not applicable', r.residual_inr??'Not reconciled', r.evidence_id]),
  )}
  ${c.bureau ? `<section><h2>Synthetic bureau observations</h2>
    <p>Fictional reports reviewed for this application. Results are limited to the listed subjects and as-of dates. Findings require independent review.</p>
    ${c.bureau.reports.map(report => `<h3>${report.type === "CONSUMER" ? "Consumer" : "Commercial"} report</h3>${table(
      ["Subject", "As of", report.type === "CONSUMER" ? "Score" : "Rank (lower is better)", "Scale", "Source evidence"],
      [[report.subject, report.asOf, report.value, report.scale.join("–"), report.source]],
    )}`).join("")}
    ${table(["Reconciled exposure", "INR"], [
      ["Business outstanding", rupees(c.bureau.exposure.businessOutstanding)],
      ["Personal outstanding", rupees(c.bureau.exposure.personalOutstanding)],
      ["Guarantee limits", rupees(c.bureau.exposure.guaranteedLimit)],
      ["Unique outstanding after review", rupees(c.bureau.exposure.uniqueOutstanding)],
      ["Overdue after review", rupees(c.bureau.exposure.overdue)],
    ])}
    ${c.bureau.findings.map(finding => `<p>${escape(finding.text)} <span class="ref">Evidence ${escape(finding.evidenceIds.join(", "))}</span></p>`).join("")}
    </section>` : ""}
  <h2>Historical cash</h2>${table(
    ["Month", "Opening", "Credits", "Debits", "Closing", "Net"],
    c.metrics.history.map((r) => [
      r.month,
      r.opening,
      r.credits,
      r.debits,
      r.closing,
      r.net,
    ]),
  )}
  <h2>Base forecast - six consecutive 30-day buckets</h2>${table(
    ["Day", "Source month", "Net", "Closing"],
    c.forecast.map((r) => [r.day, r.sourceMonth, r.net, r.closing]),
  )}
  <h2>Indicative structure and limitations</h2><p>Inventory finance; indicative annual rate ${escape(c.policy.terms.annual_rate_pct)}%, tenor ${escape(c.policy.terms.tenor_days)} days. Preliminary fictional policy matching is not lender approval. Historical seasonal proxy; excludes hypothetical new funding. Embedded debt service is not added again. Cash recovery does not establish verified affordability. Independent lender review of timing, costs and repayment source remains required.</p>
  ${c.policy.terms.processing_fee_pct !== undefined ? table(
    ["Lender term", "Indicative value"],
    [["Processing fee", c.policy.terms.processing_fee_pct + "%"], ["Fixed fee INR", c.policy.terms.fixed_fee_inr],
      ["Repayment", c.policy.terms.repayment], ["Collateral", c.policy.terms.collateral]],
  ) : ""}
  <h2>Policy results</h2>${table(
    ["Rule", "Field", "Operator / threshold", "Observed", "Result"],
    c.policy.result.results.map((r) => [
      r.id,
      r.field,
      r.op + " " + JSON.stringify(r.threshold),
      r.observed,
      r.result,
    ]),
  )}
  <h2>Analyst credit sign-off</h2><p>Actor ${escape(signoff.actorId)} | Credit approval ${escape(signoff.creditApprovalId)} | Snapshot ${escape(c.bindingHash)}</p><p>Separate approval of this exact PDF revision is required before sharing. No sanction or funds movement.</p>
  <div class="appendix"><h2>Evidence index</h2>${c.evidence.map((e) => `<section><p><b>${escape(e.id)}</b> | document ${escape(e.documentId)} | page ${e.page}</p><p>${escape(e.quote)}</p><p class="ref">SHA256 ${escape(e.sourceHash)}</p></section>`).join("")}</div></body></html>`;
}
export async function renderCam(
  c: RenderableCam,
  n: Narrative,
  revision: number,
  signoff: { actorId: string; creditApprovalId: string },
) {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    headless: true,
  });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route("**/*", (route) => route.abort());
    await page.setContent(camHtml(c, n, revision, signoff), {
      waitUntil: "load",
    });
    return await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate:
        '<div style="font:8px Arial;width:100%;text-align:center;color:#65748b">SYNTHETIC DEMO | Page <span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    await browser.close();
  }
}
