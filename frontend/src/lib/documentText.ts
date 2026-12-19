import { isTextFormat } from "../../../shared/fileFormats";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

const maxCharacters = 120_000;

export async function extractDocumentPages(
  file: File,
): Promise<Array<{ text: string; page: number | null }>> {
  if (isTextFormat(file.type)) {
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
  if (file.type === "application/vnd.openxmlformats-officedocument.presentationml.presentation") {
    const { unzipSync, strFromU8 } = await import("fflate");
    let slideCount = 0;
    let expandedBytes = 0;
    const archive = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: (entry) => {
        if (!/^ppt\/slides\/slide[0-9]+\.xml$/.test(entry.name)) return false;
        slideCount += 1;
        expandedBytes += entry.originalSize;
        if (slideCount > 500 || entry.originalSize > 500_000 || expandedBytes > 8_000_000) {
          throw new Error("The presentation exceeds the extraction limit.");
        }
        return true;
      },
    });
    const slides = Object.entries(archive).sort(([a], [b]) =>
      Number(a.match(/slide([0-9]+)/)?.[1]) - Number(b.match(/slide([0-9]+)/)?.[1]));
    const pages: Array<{ text: string; page: number | null }> = [];
    let total = 0;
    for (const [name, bytes] of slides) {
      const source = strFromU8(bytes);
      if (/<!DOCTYPE/i.test(source)) throw new Error("The presentation contains an unsupported declaration.");
      const xml = new DOMParser().parseFromString(source, "application/xml");
      if (xml.querySelector("parsererror")) throw new Error("The presentation could not be read.");
      const text = Array.from(xml.getElementsByTagNameNS("*", "t"), (node) => node.textContent ?? "").join(" ").trim();
      total += text.length;
      if (total > maxCharacters) throw new Error("Presentation text exceeds the 120,000-character indexing limit.");
      if (text) pages.push({ text, page: Number(name.match(/slide([0-9]+)/)?.[1]) });
    }
    return pages;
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
