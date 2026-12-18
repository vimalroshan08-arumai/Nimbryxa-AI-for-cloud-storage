import { afterEach, describe, expect, it, vi } from "vitest";
import { app } from "../src/index";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Worker API", () => {
  it("reports optional services as unavailable when not configured", async () => {
    const response = await app.request("/api/health", {}, {});

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      aiConfigured: false,
      aiAvailable: false,
      redisRateLimit: false,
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
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 401 })));

    const response = await app.request(
      "/api/files",
      { headers: { Authorization: "Bearer invalid-session" } },
      {
        SUPABASE_URL: "https://project.supabase.co",
        SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
      },
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Your session is invalid or has expired. Sign in again.",
    });
  });

  it("rejects an invalid public share token before storage access", async () => {
    const response = await app.request("/api/share/not-a-valid-token", {}, {});

    expect(response.status).toBe(404);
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
});
