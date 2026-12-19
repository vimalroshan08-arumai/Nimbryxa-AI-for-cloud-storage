import { describe, expect, it } from "vitest";
import { ALLOWED_FILE_TYPES, FILE_ACCEPT, fileMimeType } from "../../../shared/fileFormats";

describe("file formats", () => {
  it("accepts common documents and images with missing or browser-specific MIME types", () => {
    expect(fileMimeType("Slides.PPTX")).toBe("application/vnd.openxmlformats-officedocument.presentationml.presentation");
    expect(fileMimeType("sheet.csv", "application/vnd.ms-excel")).toBe("text/csv");
    expect(fileMimeType("photo.JPG", "image/jpeg")).toBe("image/jpeg");
    expect(fileMimeType("notes.md", "text/plain")).toBe("text/markdown");
    expect(FILE_ACCEPT).toContain(".docx");
    expect(ALLOWED_FILE_TYPES.has("image/png")).toBe(true);
  });
  it("rejects unsupported extensions and conflicting MIME types", () => {
    expect(fileMimeType("program.exe", "application/octet-stream")).toBeUndefined();
    expect(fileMimeType("photo.jpg", "text/html")).toBeUndefined();
  });
});
