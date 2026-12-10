import { PDFDocument, StandardFonts } from "pdf-lib";
import { bureauReport, type BureauReport } from "./report";

export const bureauPdfHeader = "CREDITOS SYNTHETIC BUREAU V1";

export function reportRows(report: BureauReport) {
  const typedValue = report.type === "CONSUMER" ? report.score : report.rank;
  return [
    { key: "report", text: ["REPORT", report.id, report.subject, report.type, report.asOf, report.coverage, typedValue ?? "UNKNOWN"].join(" | ") },
    ...report.facilities.map(line => ({ key: "facility/" + line.lender + "/" + line.account,
      text: ["LOAN", line.lender, line.account, line.product, line.role, line.limitPaise ?? "UNKNOWN",
        line.outstandingPaise ?? "UNKNOWN", line.overduePaise ?? "UNKNOWN", line.dpd.join(",") || "-", line.status].join(" | ") })),
    ...report.inquiries.map((inquiry, index) => ({ key: "inquiry/" + index, text: ["INQUIRY", inquiry.date, inquiry.product].join(" | ") })),
  ];
}

export async function renderBureauPdf(raw: BureauReport) {
  const report = bureauReport.parse(raw);
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595, 842]);
  const font = await pdf.embedFont(StandardFonts.Courier);
  page.drawText(bureauPdfHeader, { x: 30, y: 807, size: 14, font });
  page.drawText("Fictional data. Values in integer paise. For independent demo review only.", { x: 30, y: 786, size: 8, font });
  for (const [index, row] of reportRows(report).entries()) {
    const size = Math.min(8, 535 / font.widthOfTextAtSize(row.text, 1));
    page.drawText(row.text, { x: 30, y: 763 - index * 13, size, font });
  }
  return Buffer.from(await pdf.save());
}

export function parseBureauPdf(pages: string[]) {
  if (pages.length !== 1 || !pages[0].split("\n").some(line => line.trim() === bureauPdfHeader)) {
    throw new Error("Synthetic bureau PDF required");
  }
  const rows = pages[0].split("\n").map(row => row.trim());
  const headers = rows.filter(row => row.startsWith("REPORT | "));
  if (headers.length !== 1) throw new Error("Unclear synthetic bureau header");
  const [kind, id, subject, type, asOf, coverage, typedValue, ...extra] = headers[0].split(" | ");
  if (kind !== "REPORT" || extra.length || !typedValue || !id.startsWith("MOCK-")) throw new Error("Invalid synthetic bureau header");
  const optional = (value: string) => value === "UNKNOWN" ? null : value;
  const rating = typedValue === "UNKNOWN" ? null : /^\d{1,3}$/.test(typedValue) ? Number(typedValue) : NaN;
  const facilities = rows.filter(row => row.startsWith("LOAN | ")).map(row => {
    const [, lender, account, product, role, limit, outstanding, overdue, dpd, status, ...extraFields] = row.split(" | ");
    if (extraFields.length) throw new Error("Unexpected synthetic facility field");
    return { account, lender, product, role, status, limitPaise: optional(limit), outstandingPaise: optional(outstanding),
      overduePaise: optional(overdue), dpd: dpd === "-" ? [] : dpd.split(",").map(value => /^\d{1,3}$/.test(value) ? Number(value) : NaN) };
  });
  const inquiries = rows.filter(row => row.startsWith("INQUIRY | ")).map(row => {
    const [, date, product, ...extraFields] = row.split(" | ");
    if (extraFields.length) throw new Error("Unexpected synthetic inquiry field");
    return { date, product };
  });
  return bureauReport.parse({ type, id, subject, asOf, coverage, synthetic: true, facilities, inquiries,
    ...(type === "CONSUMER" ? { model: "MOCK-CONSUMER-V1", score: rating, scale: [300, 900] }
      : { model: "MOCK-COMMERCIAL-V1", rank: rating, scale: [1, 10], direction: "LOWER_BETTER" }),
  });
}
