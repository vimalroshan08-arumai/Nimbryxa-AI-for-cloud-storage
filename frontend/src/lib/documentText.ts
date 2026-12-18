import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import * as pdfjs from "pdfjs-dist";

const maxCharacters = 120_000;

export async function extractDocumentPages(
  file: File,
): Promise<Array<{ text: string; page: number | null }>> {
  if (file.type === "text/plain") {
    const text = await file.text();
    if (text.length > maxCharacters) {
      throw new Error("Text exceeds the 120,000-character indexing limit.");
    }
    return text.trim() ? [{ text, page: null }] : [];
  }
  if (file.type !== "application/pdf") return [];

  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  const document = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const pages: Array<{ text: string; page: number | null }> = [];
  let totalCharacters = 0;
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    const text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .trim();
    totalCharacters += text.length;
    if (totalCharacters > maxCharacters) {
      throw new Error("PDF text exceeds the 120,000-character indexing limit.");
    }
    if (text) pages.push({ text, page: pageNumber });
  }
  return pages;
}
