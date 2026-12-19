
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { extractDocumentPages } from "./documentText";

describe("Word text extraction", () => {
  it("extracts paragraphs from a DOCX without including other archive entries", async () => {
    const xml = '<w:document xmlns:w="urn:word"><w:body><w:p><w:r><w:t>Project</w:t></w:r></w:p><w:p><w:r><w:t>Budget</w:t></w:r></w:p></w:body></w:document>';
    const bytes = zipSync({ "word/document.xml": strToU8(xml), "other.txt": strToU8("ignored") });
    const file = {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as File;
    await expect(extractDocumentPages(file)).resolves.toEqual([{ text: "Project\nBudget", page: null }]);
  });
});

describe("Presentation text extraction", () => {
  it("extracts slides in numeric order", async () => {
    const bytes = zipSync({
      "ppt/slides/slide2.xml": strToU8('<s xmlns:a="urn:a"><a:t>Second</a:t></s>'),
      "ppt/slides/slide1.xml": strToU8('<s xmlns:a="urn:a"><a:t>First</a:t></s>'),
    });
    const file = {
      type: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    } as File;
    await expect(extractDocumentPages(file)).resolves.toEqual([
      { text: "First", page: 1 }, { text: "Second", page: 2 },
    ]);
  });
});
