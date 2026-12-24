import { createWorker, type Worker } from "tesseract.js";

export async function createOcrWorker(): Promise<Worker> {
  const base = new URL("/ocr/", window.location.origin).href;
  return createWorker("eng+tam", 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}tesseract-core-lstm.wasm.js`,
    langPath: base,
    workerBlobURL: false,
  });
}

export async function extractImageText(file: File): Promise<string> {
  const worker = await createOcrWorker();
  try {
    return (await worker.recognize(file)).data.text.trim().slice(0, 20_000);
  } finally {
    await worker.terminate();
  }
}
