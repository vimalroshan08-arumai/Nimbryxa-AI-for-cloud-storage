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
  let ocrCount = 0;
  let ocr: Awaited<ReturnType<typeof import("./ocr")["createOcrWorker"]>> | undefined;
  try {
  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber);
    const content = await page.getTextContent();
    let text = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .trim();
    if (!text && ocrCount >= 20) throw new Error("This PDF exceeds the 20 scanned-page OCR limit.");
    if (!text) {
      ocrCount += 1;
      const viewport = page.getViewport({ scale: 1 });
      const scaled = page.getViewport({ scale: Math.min(2, 1800 / Math.max(viewport.width, viewport.height)) });
      const canvas = window.document.createElement("canvas");
      canvas.width = Math.ceil(scaled.width);
      canvas.height = Math.ceil(scaled.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("This browser cannot render scanned PDF pages.");
      const { createOcrWorker } = await import("./ocr");
      ocr ??= await createOcrWorker();
      await page.render({ canvas, canvasContext: context, viewport: scaled }).promise;
      text = (await ocr.recognize(canvas)).data.text.trim();
    }
    totalCharacters += text.length;
    if (totalCharacters > maxCharacters) {
      throw new Error("PDF text exceeds the 120,000-character indexing limit.");
    }
    if (text) pages.push({ text, page: pageNumber });
  }
  } finally {
    await ocr?.terminate();
    await document.destroy();
  }
  return pages;
}
