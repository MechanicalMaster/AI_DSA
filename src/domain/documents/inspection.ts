import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PDFDocument, PDFDict, PDFName, PDFArray, PDFStream, PDFObject } from "pdf-lib";

export async function inspectPdf(bytes: Buffer) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  if (pdf.getPageCount() < 1 || pdf.getPageCount() > 100) throw new Error("PDF must contain 1 to 100 pages.");
  const forbidden = new Set(["JS","JavaScript","OpenAction","AA","Launch","EmbeddedFiles","RichMedia","XFA"]);
  function check(object: PDFObject) {
    if (object instanceof PDFStream) check(object.dict);
    if (object instanceof PDFArray) for (const child of object.asArray()) check(child);
    if (object instanceof PDFDict) {
      for (const [key, value] of object.entries()) {
        if (forbidden.has(key.decodeText())) throw new Error("PDF active content requires manual review.");
        check(value);
      }
      const action = object.get(PDFName.of("S"));
      if (action instanceof PDFName && ["JavaScript","Launch","GoToR","SubmitForm","ImportData","URI"].includes(action.decodeText()))
        throw new Error("PDF external actions require manual review.");
    }
  }
  for (const [, object] of pdf.context.enumerateIndirectObjects()) check(object);
  return pdf.getPageCount();
}

export class MalwareDetected extends Error {}

export async function scanPdf(path: string) {
  try {
    await promisify(execFile)(process.env.CLAMSCAN_PATH || "clamscan", ["--no-summary", "--", path], { timeout: 45000, maxBuffer: 4096 });
  } catch (error) {
    if ((error as { code?: number }).code === 1) throw new MalwareDetected("Malware scanner rejected this file.");
    throw new Error("Malware scan unavailable. Configure ClamAV and retry.");
  }
}
