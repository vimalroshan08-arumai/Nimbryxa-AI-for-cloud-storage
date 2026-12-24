import { describe, expect, it } from "vitest";
import { compareLines, highlightsFor } from "./ViewerNotes";
import { groupDuplicates, suggestedName } from "./WorkspaceInsights";
import type { FileRecord } from "../lib/api";

function file(id: string, sha256: string, summary_short: string | null = null): FileRecord {
  return { id, name: "report.pdf", storage_path: id, mime_type: "application/pdf", size_bytes: 20,
    sha256, folder_id: null, category: null, created_at: "", updated_at: "", deleted_at: null,
    indexed_at: null, summary_short, summary_detailed: null, summary_language: null };
}
describe("viewer and workspace tools", () => {
  it("compares extracted lines", () => {
    expect(compareLines("One\nTwo", "One\nThree")).toEqual({ removed: ["Two"], added: ["Three"] });
  });
  it("keeps page references on suggested highlights", () => {
    expect(highlightsFor([{ page: 3, text: "This is a sufficiently long passage to highlight." }])).toEqual([
      { page: 3, text: "This is a sufficiently long passage to highlight." },
    ]);
  });
  it("groups only matching nonempty hashes", () => {
    expect(groupDuplicates([file("a", "same"), file("b", "same"), file("c", "")]).map(g => g.map(f => f.id))).toEqual([["a", "b"]]);
  });
  it("preserves file extensions in suggested names", () => {
    expect(suggestedName(file("a", "hash"), "Project planning notes")).toBe("Project planning notes.pdf");
    expect(suggestedName(file("a", "hash"), "தரவுத்தள மேலாண்மை.pdf")).toBe("தரவுத்தள மேலாண்மை.pdf");
    expect(suggestedName(file("a", "hash"), "Name\nExplanation")).toBe("");
  });
});
