import { afterEach, describe, expect, it, vi } from "vitest";
import { getStorageUsage } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("storage usage", () => {
  it("accepts storage usage with a per-user limit", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify({
        file_count: 1,
        storage_bytes: 42,
        storage_limit_bytes: 2 * 1024 * 1024 * 1024,
      }), { status: 200 }),
    ));
    await expect(getStorageUsage("token")).resolves.toMatchObject({
      file_count: 1,
      storage_bytes: 42,
      storage_limit_bytes: 2 * 1024 * 1024 * 1024,
    });
  });

  it("rejects an unexpected RPC-shaped array", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ file_count: 1, storage_bytes: 42 }]), { status: 200 }),
    ));
    await expect(getStorageUsage("token")).rejects.toThrow("Storage usage returned an invalid response");
  });
});
