import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const origins = new Set(["http://127.0.0.1:5173", "http://localhost:5173"]);
const maxBodyBytes = 32_000;

function reply(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  response.end(JSON.stringify(payload));
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let length = 0;
    let tooLarge = false;
    request.on("data", (chunk) => {
      if (tooLarge) return;
      length += chunk.length;
      if (length > maxBodyBytes) {
        tooLarge = true;
        chunks.length = 0;
        reject(new Error("Speech request is too large."));
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      if (!tooLarge) resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
}

export function createEspeakServer(command = process.env.ESPEAK_COMMAND || "espeak-ng") {
  return createServer(async (request, response) => {
    const origin = request.headers.origin;
    if (!origin || !origins.has(origin)) {
      reply(response, 403, { error: "Only the local Nimbryxa development site can use eSpeak." });
      return;
    }
    response.setHeader("Access-Control-Allow-Origin", origin);
    response.setHeader("Vary", "Origin");
    response.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    response.setHeader("Access-Control-Allow-Headers", "Content-Type");
    response.setHeader("Cache-Control", "no-store");

    if (request.method === "OPTIONS") {
      response.writeHead(204);
      response.end();
      return;
    }
    if (request.method !== "POST" || request.url !== "/speech") {
      reply(response, 404, { error: "Speech endpoint not found." });
      return;
    }
    if (!request.headers["content-type"]?.startsWith("application/json")) {
      reply(response, 415, { error: "Send speech text as JSON." });
      return;
    }

    let input;
    try {
      input = JSON.parse(await readBody(request));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Speech request is invalid.";
      reply(response, message === "Speech request is too large." ? 413 : 400, { error: message });
      return;
    }
    const text = typeof input?.text === "string" ? input.text.trim() : "";
    const language = input?.language;
    const rate = Number(input?.rate);
    if (!text || text.length > 15_000 || !["en", "ta"].includes(language) || !Number.isFinite(rate) || rate < 0.7 || rate > 1.3) {
      reply(response, 400, { error: "Text, language or speech speed is invalid." });
      return;
    }

    const voice = language === "ta" ? "ta" : "en-us";
    const wordsPerMinute = String(Math.round(175 * rate));
    const child = spawn(command, ["-v", voice, "-s", wordsPerMinute, "--stdout", "--stdin"], {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    const chunks = [];
    let stderr = "";
    let finished = false;
    const timeout = setTimeout(() => child.kill(), 30_000);
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk.toString("utf8")).slice(-1000);
    });
    child.on("error", () => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      reply(response, 503, { error: "eSpeak NG is unavailable. Install it and ensure espeak-ng is on PATH." });
    });
    child.on("close", (code) => {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      if (code !== 0 || !chunks.length) {
        reply(response, 503, {
          error: code === null ? "eSpeak NG timed out." : stderr.trim() || "eSpeak NG could not synthesize this text.",
        });
        return;
      }
      response.writeHead(200, {
        "Content-Type": "audio/wav",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": origin,
        "Vary": "Origin",
      });
      response.end(Buffer.concat(chunks));
    });
    request.on("close", () => {
      if (!request.complete && !finished) child.kill();
    });
    child.stdin.end(text);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.ESPEAK_PORT || 8790);
  const server = createEspeakServer();
  server.listen(port, "127.0.0.1", () => {
    console.log(`Local eSpeak listening at http://127.0.0.1:${port}/speech`);
  });
}
