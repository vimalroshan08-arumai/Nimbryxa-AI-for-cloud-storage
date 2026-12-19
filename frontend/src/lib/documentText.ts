import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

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
  if (file.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document") {
    const { unzipSync, strFromU8 } = await import("fflate");
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => entry.name === "word/document.xml" && entry.originalSize <= 2_000_000,
    });
    const xml = archive["word/document.xml"];
    if (!xml) throw new Error("The Word document is invalid or exceeds the extraction limit.");
    const source = strFromU8(xml);
    if (/<!DOCTYPE/i.test(source)) throw new Error("The Word document contains an unsupported declaration.");
    const document = new DOMParser().parseFromString(source, "application/xml");
    if (document.querySelector("parsererror")) throw new Error("The Word document could not be read.");
    const paragraphs = Array.from(document.getElementsByTagNameNS("*", "p"), (paragraph) =>
      Array.from(paragraph.getElementsByTagNameNS("*", "t"), (text) => text.textContent ?? "").join(""));
    const text = paragraphs.join("\n").trim();
    if (text.length > maxCharacters) throw new Error("Word text exceeds the 120,000-character indexing limit.");
    return text ? [{ text, page: null }] : [];
  }
  if (file.type !== "application/pdf") return [];

  const pdfjs = await import("pdfjs-dist");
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
