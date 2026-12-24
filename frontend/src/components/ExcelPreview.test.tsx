import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ExcelPreview from "./ExcelPreview";
import { columnName, sheetWidth } from "../lib/excelPreview";

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage?: (event: MessageEvent) => void;
  onerror?: () => void;
  terminate = vi.fn();
  postMessage() {
    queueMicrotask(() => this.onmessage?.({ data: { sheets: [
      { name: "Budget", rows: [["Item", "Cost"], ["Books", "42"]], truncated: false },
      { name: "Notes", rows: [["Hello"]], truncated: false },
    ] } } as MessageEvent));
  }
  constructor() { MockWorker.instances.push(this); }
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); MockWorker.instances = []; });

describe("Excel preview", () => {
  it("labels columns beyond Z and handles empty sheets", () => {
    expect([0, 25, 26, 701, 702].map(columnName)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]);
    expect(sheetWidth([[], ["a", "b"]])).toBe(2);
  });

  it("renders workbook cells and switches worksheets locally", async () => {
    vi.stubGlobal("Worker", MockWorker);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2]))));
    render(<ExcelPreview url="https://storage.example/book.xlsx?token=private" name="book.xlsx" />);
    expect(await screen.findByRole("cell", { name: "Books" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "B" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Notes" }));
    expect(screen.getByRole("cell", { name: "Hello" })).toBeInTheDocument();
    expect(MockWorker.instances[0].terminate).toHaveBeenCalled();
  });

  it("reports inaccessible workbooks", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 403 })));
    render(<ExcelPreview url="https://storage.example/book.xlsx" name="book.xlsx" />);
    expect(await screen.findByRole("alert")).toHaveTextContent("secure workbook link");
  });
});
