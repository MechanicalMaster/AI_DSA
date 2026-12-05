import { PDFParse } from "pdf-parse";

export async function pdfPages(bytes: Buffer) {
  const parser = new PDFParse({ data: bytes, isEvalSupported: false, useSystemFonts: false });
  try {
    const result = await parser.getText();
    if (result.total < 1 || result.total > 100) throw new Error("Page count unsupported");
    const pages = result.pages.map(p => p.text);
    if (pages.some(p => !p.trim()) || pages.join("").length > 500000) throw new Error("Searchable page text required");
    return pages;
  } finally { await parser.destroy(); }
}
