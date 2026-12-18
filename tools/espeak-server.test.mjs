import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createEspeakServer } from "./espeak-server.mjs";

const servers = [];

async function openServer(command = "nimbryxa-test-espeak-not-installed") {
  const server = createEspeakServer(command);
  servers.push(server);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}/speech`;
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((resolve) => server.close(resolve))));
});

test("refuses requests from non-local web origins", async () => {
  const url = await openServer();
  const response = await fetch(url, {
    method: "POST",
    headers: { Origin: "https://example.com", "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", language: "en", rate: 1 }),
  });
  assert.equal(response.status, 403);
});

test("validates the speech request before starting the local synthesizer", async () => {
  const url = await openServer();
  const response = await fetch(url, {
    method: "POST",
    headers: { Origin: "http://127.0.0.1:5173", "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", language: "fr", rate: 1 }),
  });
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /invalid/i);
});

test("reports a missing local eSpeak installation clearly", async () => {
  const url = await openServer();
  const response = await fetch(url, {
    method: "POST",
    headers: { Origin: "http://127.0.0.1:5173", "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", language: "en", rate: 1 }),
  });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /Install it/i);
});
