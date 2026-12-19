import { afterEach, describe, expect, it, vi } from "vitest";
import { getStorageUsage } from "./api";

afterEach(() => vi.unstubAllGlobals());

describe("storage usage", () => {
  it("rejects an unexpected RPC-shaped array", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ file_count: 1, storage_bytes: 42 }]), { status: 200 }),
    ));
    await expect(getStorageUsage("token")).rejects.toThrow("Storage usage returned an invalid response");
  });
});
