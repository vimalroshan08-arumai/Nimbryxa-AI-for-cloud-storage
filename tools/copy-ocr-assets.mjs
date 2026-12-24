import { copyFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(new URL("../frontend/package.json", import.meta.url));
const root = dirname(fileURLToPath(import.meta.url));
const destination = join(root, "../frontend/public/ocr");
await mkdir(destination, { recursive: true });
for (const [pkg, source, target] of [
  ["tesseract.js", "dist/worker.min.js", "worker.min.js"],
  ["tesseract.js-core", "tesseract-core-lstm.wasm.js", "tesseract-core-lstm.wasm.js"],
  ["@tesseract.js-data/eng", "4.0.0_best_int/eng.traineddata.gz", "eng.traineddata.gz"],
  ["@tesseract.js-data/tam", "4.0.0_best_int/tam.traineddata.gz", "tam.traineddata.gz"],
]) {
  await copyFile(join(dirname(require.resolve(`${pkg}/package.json`)), source), join(destination, target));
}
