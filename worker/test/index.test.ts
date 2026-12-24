import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { app } from "../src/index";

const userId = "00000000-0000-4000-8000-000000000001";
const fileId = "00000000-0000-4000-8000-000000000002";
const authEnv = {
  SUPABASE_URL: "https://project.supabase.co",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
};

type MockAiRun = (model: string, inputs: Record<string, unknown>) => Promise<Record<string, unknown>>;

function mockAI(run: MockAiRun): Ai {
  return { run } as unknown as Ai;
}

function stubSupabaseFetch(handler: (url: URL, init?: RequestInit) => Response) {
  vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.endsWith("/auth/v1/user")) {
      return Promise.resolve(new Response(JSON.stringify({ id: userId }), { status: 200 }));
    }
    return Promise.resolve(handler(new URL(url), init));
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Durable indexing and favorites", () => {
  it("queues extracted pages only for the authenticated file owner", async () => {
    let queued: Record<string, unknown> | undefined;
    stubSupabaseFetch((url, init) => {
      if (url.pathname === "/rest/v1/files") {
        expect(url.searchParams.get("user_id")).toBe(`eq.${userId}`);
        return Response.json([{ id: fileId, sha256: "b".repeat(64), deleted_at: null }]);
      }
      if (url.pathname === "/rest/v1/rpc/enqueue_document_processing_job") {
        queued = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json("00000000-0000-4000-8000-000000000003");
      }
      throw new Error(`Unexpected request ${url.pathname}`);
    });
    const response = await app.request(`/api/files/${fileId}/index`, {
      method: "POST", headers: { Authorization: "Bearer valid-session" },
      body: JSON.stringify({ pages: [{ text: "Example text", page: 2 }] }),
    }, { ...authEnv, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" });
    await expect(response.json()).resolves.toMatchObject({ queued: true });
    expect(queued).toMatchObject({ p_file_id: fileId, p_user_id: userId, p_sha: "b".repeat(64),
      p_pages: [{ text: "Example text", page: 2 }] });
  });

  it("publishes a claimed job with its attempt and embedding generation", async () => {
    let claims = 0;
    let published: Record<string, unknown> | undefined;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname;
      if (path === "/rest/v1/files") return Response.json([]);
      if (path.endsWith("/claim_next_document_processing_job")) {
        return Response.json(claims++ ? [] : [{ id: fileId, user_id: userId, file_id: fileId,
          content_sha256: "b".repeat(64), embedding_model: "@cf/baai/bge-m3",
          source_pages: [{ text: "Example text", page: 2 }], status: "processing", attempt_count: 1 }]);
      }
      if (path.endsWith("/publish_document_processing_job")) {
        published = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return Response.json(true);
      }
      throw new Error(`Unexpected request ${path}`);
    }));
    const ai = mockAI(async () => ({ shape: [1, 1024], data: [Array(1024).fill(0.1)] }));
    let work: Promise<unknown> | undefined;
    worker.scheduled({} as ScheduledController, { ...authEnv, AI: ai, SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test" }, {
      waitUntil: (promise: Promise<unknown>) => { work = promise; },
    } as ExecutionContext);
    await work;
    expect(published).toMatchObject({ p_job_id: fileId, p_attempt: 1,
      p_chunks: [{ content: "Example text", page_number: 2, chunk_index: 0 }] });
  });

  it("filters favorites within the current user's files", async () => {
    stubSupabaseFetch((url) => {
      expect(url.searchParams.get("user_id")).toBe(`eq.${userId}`);
      expect(url.searchParams.get("is_favorite")).toBe("eq.true");
      return Response.json([]);
    });
    const response = await app.request("/api/files?favorites=true", {
      headers: { Authorization: "Bearer valid-session" },
    }, authEnv);
    expect(response.status).toBe(200);
  });

  it("scopes search to the authenticated user and requested file type", async () => {
    let args: Record<string, unknown> | undefined;
    stubSupabaseFetch((url, init) => {
      expect(url.pathname).toBe("/rest/v1/rpc/search_document_chunks_filtered");
      args = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([]);
    });
    const response = await app.request("/api/search", {
      method: "POST", headers: { Authorization: "Bearer valid-session" },
      body: JSON.stringify({ query: "budget", scope: { folderId: fileId, kind: "images" } }),
    }, authEnv);
    expect(response.status).toBe(200);
    expect(args).toMatchObject({ p_user_id: userId, p_folder_id: fileId, p_file_id: null, p_embedding: null });
    expect((args?.p_mime_types as string[]).every((mime) => mime.startsWith("image/"))).toBe(true);
  });
});

describe("Worker API", () => {
  it("unwraps the table returned by the storage usage RPC", async () => {
    stubSupabaseFetch((url) => {
      expect(url.pathname).toBe("/rest/v1/rpc/get_storage_usage");
      return new Response(JSON.stringify([{
        file_count: 3, storage_bytes: 2048, trash_count: 0, folder_count: 2, indexed_count: 1,
        storage_limit_bytes: 2147483648,
      }]), { status: 200 });
    });
    const response = await app.request("/api/storage-usage", {
      headers: { Authorization: "Bearer valid-session" },
    }, authEnv);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      file_count: 3, storage_bytes: 2048, trash_count: 0, folder_count: 2, indexed_count: 1,
      storage_limit_bytes: 2147483648,
    });
  });

  it("rejects malformed storage usage without crashing the dashboard", async () => {
    stubSupabaseFetch(() => new Response("[]", { status: 200 }));
    const response = await app.request("/api/storage-usage", {
      headers: { Authorization: "Bearer valid-session" },
    }, authEnv);
    expect(response.status).toBe(502);
  });

  it("reports Workers AI as unavailable when no binding exists", async () => {
    const response = await app.request("/api/health", {}, {});

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      aiConfigured: false,
      aiAvailable: null,
      aiStatus: "unavailable",
      redisRateLimit: false,
    });
  });

  it("reports a configured binding without claiming it has been probed", async () => {
    const response = await app.request("/api/health", {}, {
      AI: mockAI(async () => ({})),
    });

    await expect(response.json()).resolves.toMatchObject({
      aiConfigured: true,
      aiAvailable: null,
      aiStatus: "configured",
    });
  });

  it("returns a clear configuration error for private routes without Supabase", async () => {
    const response = await app.request("/api/files", {}, {});

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Supabase is not configured. See the setup guide.",
    });
  });

  it("rejects an invalid Supabase session before accessing private files", async () => {
    const run = vi.fn(async () => ({}));
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));

    const response = await app.request(
      "/api/files",
      { headers: { Authorization: "Bearer invalid-session" } },
      {
        ...authEnv,
        AI: mockAI(run),
      },
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Your session is invalid or has expired. Sign in again.",
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects an invalid public share token before storage access", async () => {
    const response = await app.request("/api/share/not-a-valid-token", {}, {});

    expect(response.status).toBe(404);
  });

  it("returns preview and download URLs with the Storage API prefix and encoded nested paths", async () => {
    const filePath = `${userId}/${fileId}/folder with space/Résumé.pdf`;
    const encodedPath = filePath.split("/").map(encodeURIComponent).join("/");
    stubSupabaseFetch((url, init) => {
      if (url.pathname === "/rest/v1/rpc/get_shared_file") {
        return new Response(JSON.stringify([{
          storage_path: filePath,
          file_name: "Résumé final.pdf",
          mime_type: "application/pdf",
          expires_at: "2027-01-01T00:00:00.000Z",
        }]), { status: 200 });
      }
      expect(url.pathname).toBe(`/storage/v1/object/sign/nimbryxa-files/${encodedPath}`);
      expect(init?.method).toBe("POST");
      expect(init?.body).toBe(JSON.stringify({ expiresIn: 300 }));
      return new Response(JSON.stringify({ signedURL: `/object/sign/nimbryxa-files/${encodedPath}?token=signed%2Ftoken` }), { status: 200 });
    });

    const response = await app.request(`/api/share/${"a".repeat(43)}`, {}, {
      ...authEnv,
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
      STORAGE_BUCKET: "nimbryxa-files",
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      name: "Résumé final.pdf",
      mime_type: "application/pdf",
      expires_at: "2027-01-01T00:00:00.000Z",
      preview_url: `https://project.supabase.co/storage/v1/object/sign/nimbryxa-files/${encodedPath}?token=signed%2Ftoken`,
      download_url: `https://project.supabase.co/storage/v1/object/sign/nimbryxa-files/${encodedPath}?token=signed%2Ftoken&download=R%C3%A9sum%C3%A9+final.pdf`,
    });
  });

  it("does not sign a public share that is expired or revoked", async () => {
    let storageWasCalled = false;
    stubSupabaseFetch((url) => {
      if (url.pathname === "/rest/v1/rpc/get_shared_file") return new Response("[]", { status: 200 });
      storageWasCalled = true;
      return new Response("{}", { status: 404 });
    });

    const response = await app.request(`/api/share/${"b".repeat(43)}`, {}, {
      ...authEnv,
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    });

    expect(response.status).toBe(404);
    expect(storageWasCalled).toBe(false);
  });

  it("reports a missing shared Storage object as unavailable", async () => {
    stubSupabaseFetch((url) => {
      if (url.pathname === "/rest/v1/rpc/get_shared_file") {
        return new Response(JSON.stringify([{
          storage_path: `${userId}/${fileId}/missing.pdf`,
          file_name: "missing.pdf",
          mime_type: "application/pdf",
          expires_at: "2027-01-01T00:00:00.000Z",
        }]), { status: 200 });
      }
      return new Response(JSON.stringify({ error: "Object not found" }), { status: 404 });
    });

    const response = await app.request(`/api/share/${"c".repeat(43)}`, {}, {
      ...authEnv,
      SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
    });

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({ error: "The shared file could not be opened." });
  });

  it("rejects unsupported upload metadata after validating the Supabase session", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }), { status: 200 }),
    ));

    const response = await app.request(
      "/api/files",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-looking-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: "malware.exe",
          storage_path: "00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/malware.exe",
          mime_type: "application/x-msdownload",
          size_bytes: 100,
          sha256: "a".repeat(64),
        }),
      },
      {
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
        SUPABASE_SERVICE_ROLE_KEY: "sb_secret_test",
        MAX_UPLOAD_MB: "25",
      },
    );

    expect(response.status).toBe(415);
  });

  it("maps Workers AI BGE-M3 vectors into the authorized semantic search RPC", async () => {
    const run = vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
      if ("text" in inputs) {
        return { shape: [1, 1024], data: [Array(1024).fill(0.25)] };
      }
      return { response: "unused" };
    });
    let rpcBody: Record<string, unknown> | undefined;
    stubSupabaseFetch((url, init) => {
      if (url.pathname.endsWith("/rpc/search_document_chunks")) {
        rpcBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify([{
          file_id: fileId,
          file_name: "report.pdf",
          content: "Project results",
          page_number: 1,
          similarity: 0.9,
        }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      "/api/search",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: "project report" }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ semantic: true });
    expect(run).toHaveBeenCalledWith("@cf/baai/bge-m3", {
      text: ["project report"],
      truncate_inputs: false,
    });
    expect(rpcBody).toMatchObject({
      match_user_id: userId,
      match_embedding_model: "@cf/baai/bge-m3",
    });
    expect((rpcBody?.query_embedding as number[])).toHaveLength(1024);
  });

  it("falls back to authenticated keyword search if Workers AI returns the wrong vector dimension", async () => {
    const run = vi.fn(async () => ({ shape: [1, 768], data: [Array(768).fill(0.1)] }));
    const calledRpcs: string[] = [];
    stubSupabaseFetch((url) => {
      if (url.pathname.includes("/rpc/")) calledRpcs.push(url.pathname);
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      "/api/search",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ query: "project report" }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ results: [], semantic: false });
    expect(calledRpcs).toEqual([
      "/rest/v1/rpc/keyword_search_documents",
      "/rest/v1/rpc/keyword_search_documents",
    ]);
  });

  it("reuses embeddings already generated for the active file hash and model", async () => {
    const run = vi.fn(async () => ({}));
    stubSupabaseFetch((url) => {
      if (url.pathname.endsWith("/files")) {
        return new Response(JSON.stringify([{
          id: fileId,
          user_id: userId,
          name: "report.txt",
          storage_path: `${userId}/${fileId}/report.txt`,
          mime_type: "text/plain",
          size_bytes: 200,
          sha256: "b".repeat(64),
          folder_id: null,
          category: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
          deleted_at: null,
          indexed_at: "2026-01-01T00:00:00Z",
          summary_short: null,
          summary_detailed: null,
          summary_language: null,
          summary_sha256: null,
          summary_model: null,
          embedding_model: "@cf/baai/bge-m3",
          embedding_sha256: "b".repeat(64),
          embedding_version: "00000000-0000-4000-8000-000000000003",
          indexing_pipeline_version: 2,
        }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      `/api/files/${fileId}/index`,
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ pages: [{ text: "Existing indexed content.", page: 1 }] }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ indexed: 0, cached: true });
    expect(run).not.toHaveBeenCalled();
  });

  it("cleans up only the previously active embedding generation", async () => {
    const oldVersion = "00000000-0000-4000-8000-000000000003";
    let cleanup: URL | undefined;
    stubSupabaseFetch((url, init) => {
      if (url.pathname.endsWith("/files") && !init?.method) {
        return new Response(JSON.stringify([{
          id: fileId,
          user_id: userId,
          sha256: "b".repeat(64),
          embedding_model: "old-model",
          embedding_version: oldVersion,
        }]), { status: 200 });
      }
      if (url.pathname.endsWith("/document_chunks") && init?.method === "DELETE") {
        cleanup = url;
      }
      return new Response(null, { status: 204 });
    });
    const response = await app.request(
      `/api/files/${fileId}/index`,
      {
        method: "POST",
        headers: { Authorization: "Bearer valid-session", "Content-Type": "application/json" },
        body: JSON.stringify({ pages: [{ text: "New indexed content.", page: 1 }] }),
      },
      { ...authEnv, AI: mockAI(async () => ({ shape: [1, 1024], data: [Array(1024).fill(0.1)] })) },
    );
    expect(response.status).toBe(200);
    expect(cleanup?.searchParams.get("embedding_model")).toBe("eq.old-model");
    expect(cleanup?.searchParams.get("embedding_version")).toBe(`eq.${oldVersion}`);
  });

  it("maps Workers AI chat output and retains actual document source references", async () => {
    const run = vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
      if ("text" in inputs) return { shape: [1, 1024], data: [Array(1024).fill(0.1)] };
      return { response: "The report lists project results. [1]" };
    });
    stubSupabaseFetch((url) => {
      if (url.pathname.endsWith("/rpc/search_document_chunks")) {
        return new Response(JSON.stringify([{
          file_id: fileId,
          file_name: "report.pdf",
          content: "Project results",
          page_number: 4,
          similarity: 0.8,
        }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      "/api/chat",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ question: "What are the results?" }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      answer: "The report lists project results. [1]",
      sources: [{ file_id: fileId, file_name: "report.pdf", page_number: 4 }],
    });
    expect(run).toHaveBeenNthCalledWith(2, "@cf/meta/llama-3.1-8b-instruct-fp8-fast", expect.objectContaining({
      messages: expect.arrayContaining([expect.objectContaining({ role: "user" })]),
    }));
  });

  it("answers public support questions from product facts without accessing private files", async () => {
    let chatInput: Record<string, unknown> | undefined;
    const run = vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
      chatInput = inputs;
      return { response: "Choose Forgot password? on the Sign In screen." };
    });

    const response = await app.request(
      "/api/support",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.191" },
        body: JSON.stringify({ message: "How do I reset my password?", language: "en" }),
      },
      { AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      answer: "Choose Forgot password? on the Sign In screen.",
    });
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("@cf/meta/llama-3.1-8b-instruct-fp8-fast", expect.objectContaining({
      messages: expect.arrayContaining([
        expect.objectContaining({ role: "user", content: expect.stringContaining("How do I reset my password?") }),
      ]),
    }));
    const messages = chatInput?.messages as Array<{ role: string; content: string }>;
    expect(messages.some((message) => message.content.includes("private_document"))).toBe(false);
    expect(messages[0].content).toContain("Do not claim to access documents");
  });

  it("validates support payloads and rate-limits support inference", async () => {
    const invalid = await app.request(
      "/api/support",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.192" },
        body: JSON.stringify({ message: "Help", context: "private file text" }),
      },
      { AI: mockAI(async () => ({ response: "unused" })) },
    );
    expect(invalid.status).toBe(400);

    const run = vi.fn(async () => ({ response: "Use the built-in help topics." }));
    const env = { AI: mockAI(run) };
    const headers = { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.193" };
    const requests = await Promise.all(Array.from({ length: 11 }, () => app.request(
      "/api/support",
      { method: "POST", headers, body: JSON.stringify({ message: "Where do I find settings?" }) },
      env,
    )));

    expect(requests.slice(0, 10).every((response) => response.status === 200)).toBe(true);
    expect(requests[10].status).toBe(429);
    expect(requests[10].headers.get("Retry-After")).toBeTruthy();
    expect(run).toHaveBeenCalledTimes(10);
  });

  it("stores summaries from Workers AI and tags the cache with model and file hash", async () => {
    const run = vi.fn(async () => ({ response: "A short, sourced summary." }));
    let updateBody: Record<string, unknown> | undefined;
    stubSupabaseFetch((url, init) => {
      if (url.pathname.endsWith("/files")) {
        if (init?.method === "PATCH") {
          updateBody = JSON.parse(String(init.body)) as Record<string, unknown>;
          return new Response(null, { status: 204 });
        }
        return new Response(JSON.stringify([{
          id: fileId,
          user_id: userId,
          name: "report.txt",
          storage_path: `${userId}/${fileId}/report.txt`,
          mime_type: "text/plain",
          size_bytes: 200,
          sha256: "a".repeat(64),
          folder_id: null,
          category: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
          deleted_at: null,
          indexed_at: "2026-01-01T00:00:00Z",
          summary_short: null,
          summary_detailed: null,
          summary_language: null,
          summary_sha256: null,
          summary_model: null,
          embedding_model: null,
          embedding_sha256: null,
          embedding_version: null,
        }]), { status: 200 });
      }
      if (url.pathname.endsWith("/document_chunks")) {
        return new Response(JSON.stringify([{ content: "The project met its milestone.", page_number: 1 }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      "/api/summaries",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ file_id: fileId, mode: "short", language: "en" }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ summary: "A short, sourced summary.", cached: false });
    expect(updateBody).toMatchObject({
      summary_short: "A short, sourced summary.",
      summary_sha256: "a".repeat(64),
      summary_model: "@cf/meta/llama-3.1-8b-instruct-fp8-fast",
    });
  });

  it("returns real excerpts when the chat quota is exhausted", async () => {
    const run = vi.fn(async (_model: string, inputs: Record<string, unknown>) => {
      if ("text" in inputs) return { shape: [1, 1024], data: [Array(1024).fill(0.1)] };
      throw new Error("daily quota exceeded");
    });
    stubSupabaseFetch((url) => {
      if (url.pathname.endsWith("/rpc/search_document_chunks")) {
        return new Response(JSON.stringify([{
          file_id: fileId,
          file_name: "report.pdf",
          content: "Project results",
          page_number: null,
          similarity: 0.8,
        }]), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    });

    const response = await app.request(
      "/api/chat",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer valid-session",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ question: "Summarize my report" }),
      },
      { ...authEnv, AI: mockAI(run) },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      answer: expect.stringContaining("Project results"),
      sources: [{ index: 1, file_id: fileId, file_name: "report.pdf", page_number: null }],
    });
  });

  it("enforces request rate limits without making a real AI request", async () => {
    const headers = { "CF-Connecting-IP": "198.51.100.142" };
    const env = { RATE_LIMIT_MAX: "1", RATE_LIMIT_WINDOW_SECONDS: "60" };
    expect((await app.request("/api/health", { headers }, env)).status).toBe(200);
    expect((await app.request("/api/health", { headers }, env)).status).toBe(429);
  });
});

describe("Document fallback and Trash", () => {
  const file = {
    id: fileId, user_id: userId, name: "report.txt",
    storage_path: `${userId}/${fileId}/report.txt`,
    sha256: "b".repeat(64), deleted_at: null,
    embedding_model: null, embedding_version: null,
  };
  const headers = { Authorization: "Bearer valid-session", "Content-Type": "application/json" };

  it("indexes readable text for keyword search when Workers AI is unavailable", async () => {
    let chunk: Record<string, unknown> | undefined;
    let update: Record<string, unknown> | undefined;
    stubSupabaseFetch((url, init) => {
      if (url.pathname === "/rest/v1/files" && !init?.method) return Response.json([file]);
      if (url.pathname === "/rest/v1/document_chunks" && init?.method === "POST") {
        chunk = (JSON.parse(String(init.body)) as Array<Record<string, unknown>>)[0];
        return Response.json({});
      }
      if (url.pathname === "/rest/v1/files" && init?.method === "PATCH") {
        update = JSON.parse(String(init.body)) as Record<string, unknown>;
      }
      return new Response(null, { status: 204 });
    });
    const response = await app.request(`/api/files/${fileId}/index`, {
      method: "POST", headers, body: JSON.stringify({ pages: [{ text: "Project budget is 500", page: null }] }),
    }, authEnv);
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ indexed: 1, mode: "keyword" });
    expect(chunk).toMatchObject({ content: "Project budget is 500", embedding_model: "local:lexical-v1" });
    expect(chunk?.embedding).toHaveLength(1024);
    expect(update).toMatchObject({ embedding_model: "local:lexical-v1" });
  });

  it("only purges an owned file already in Trash", async () => {
    const calls: string[] = [];
    stubSupabaseFetch((url, init) => {
      calls.push(url.pathname);
      if (url.pathname === "/rest/v1/files" && !init?.method) return Response.json([file]);
      return Response.json([]);
    });
    const response = await app.request(`/api/files/${fileId}/purge`, { method: "POST", headers }, {
      ...authEnv, SUPABASE_SERVICE_ROLE_KEY: "test-server-key",
    });
    expect(response.status).toBe(409);
    expect(calls).toEqual(["/rest/v1/files"]);
  });

  it("removes the storage object before deleting trashed metadata", async () => {
    const calls: string[] = [];
    stubSupabaseFetch((url, init) => {
      calls.push(url.pathname + ":" + (init?.method ?? "GET"));
      if (!init?.method) return Response.json([{ ...file, deleted_at: "2026-01-01T00:00:00Z" }]);
      if (url.pathname.startsWith("/storage/")) {
        expect(JSON.parse(String(init.body))).toEqual({ prefixes: [file.storage_path] });
        return Response.json([{ name: file.storage_path }]);
      }
      expect(url.searchParams.get("deleted_at")).toBe("not.is.null");
      return Response.json([{ id: fileId }]);
    });
    const response = await app.request(`/api/files/${fileId}/purge`, { method: "POST", headers }, {
      ...authEnv, SUPABASE_SERVICE_ROLE_KEY: "test-server-key",
    });
    expect(response.status).toBe(200);
    expect(calls).toEqual(["/rest/v1/files:GET", "/storage/v1/object/nimbryxa-files:DELETE", "/rest/v1/files:DELETE"]);
  });
});
