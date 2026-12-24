import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DocumentStudio from "./DocumentStudio";
import { askFiles, createStudyMaterial } from "../lib/api";

vi.mock("../lib/api", () => ({
  askFiles: vi.fn(),
  createStudyMaterial: vi.fn(),
  generateFileStudio: vi.fn(),
  summarizeFile: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("DocumentStudio", () => {
  it("limits questions to the open file and opens cited pages", async () => {
    vi.mocked(askFiles).mockResolvedValue({
      answer: "The report states the project finished in March.",
      sources: [{ index: 1, file_id: "file-1", file_name: "report.pdf", page_number: 4 }],
    });
    const onOpenPage = vi.fn();
    render(<DocumentStudio
      file={{ id: "file-1", name: "report.pdf", indexed_at: "2026-01-01T00:00:00Z" }}
      token="session"
      onOpenPage={onOpenPage}
    />);
    fireEvent.click(screen.getByRole("button", { name: /Ask this file/ }));
    fireEvent.change(screen.getByLabelText("Your question"), { target: { value: "When did it finish?" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));

    await screen.findByText("The report states the project finished in March.");
    expect(askFiles).toHaveBeenCalledWith("session", "When did it finish?", "en", { fileId: "file-1" });
    fireEvent.click(screen.getByRole("button", { name: "Page 4" }));
    expect(onOpenPage).toHaveBeenCalledWith(4);
  });

  it("generates and reveals study material for the selected file", async () => {
    vi.mocked(createStudyMaterial).mockResolvedValue({
      title: "Revision set",
      items: [{ prompt: "What is the key idea?", answer: "The stated result.", explanation: "This is supported by the report.", page_number: 2 }],
      sources: [{ page_number: 2 }],
    });
    render(<DocumentStudio
      file={{ id: "file-1", name: "report.pdf", indexed_at: "2026-01-01T00:00:00Z" }}
      token="session"
      onOpenPage={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: /^Study/ }));
    fireEvent.click(screen.getByRole("button", { name: "Generate study set" }));

    expect(await screen.findByText("What is the key idea?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reveal answer" }));
    expect(await screen.findByText("The stated result.")).toBeInTheDocument();
    expect(createStudyMaterial).toHaveBeenCalledWith("session", "file-1", "flashcards", "en");
  });

  it("explains when indexing is still needed and offers an index action", async () => {
    const onIndex = vi.fn();
    render(<DocumentStudio file={{ id: "file-1", name: "report.pdf" }} token="session" onOpenPage={vi.fn()} onIndex={onIndex} />);
    expect(screen.getByText("File content is not indexed yet")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Index this file" }));
    await waitFor(() => expect(onIndex).toHaveBeenCalledOnce());
  });
});
