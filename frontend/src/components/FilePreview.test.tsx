import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import FilePreview from "./FilePreview";
import { signedFileUrl } from "../lib/api";

vi.mock("../lib/api", () => ({ signedFileUrl: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("FilePreview", () => {
  it("renders a private PDF in the in-app viewer and creates a download URL", async () => {
    vi.mocked(signedFileUrl)
      .mockResolvedValueOnce("https://storage.example/preview?token=preview")
      .mockResolvedValueOnce("https://storage.example/preview?token=download&download=report.pdf");

    render(<FilePreview file={{
      id: "file-1", name: "report.pdf", mime_type: "application/pdf", storage_path: "user/reports/report.pdf",
    }} onClose={vi.fn()} />);

    expect(await screen.findByTitle("PDF preview of report.pdf")).toHaveAttribute("src", "https://storage.example/preview?token=preview");
    expect(screen.getByRole("link", { name: /Download/ })).toHaveAttribute("href", "https://storage.example/preview?token=download&download=report.pdf");
    expect(signedFileUrl).toHaveBeenCalledTimes(2);
  });

  it("shows a collapsible Document Studio only for an authenticated private preview", async () => {
    vi.mocked(signedFileUrl)
      .mockResolvedValueOnce("https://storage.example/preview")
      .mockResolvedValueOnce("https://storage.example/download");
    render(<FilePreview
      file={{ id: "file-1", name: "report.pdf", mime_type: "application/pdf", storage_path: "user/report.pdf" }}
      token="private-session"
      onClose={vi.fn()}
    />);

    expect(await screen.findByText("Document Studio")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close Document Studio" }));
    expect(screen.queryByText("Document Studio")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Open Document Studio" }));
    expect(await screen.findByText("Document Studio")).toBeInTheDocument();
  });

  it("shows an image with zoom controls for a public share URL", async () => {
    render(<FilePreview
      file={{ name: "photo.png", mime_type: "image/png" }}
      sourceUrl="https://storage.example/photo.png?token=read"
      downloadUrl="https://storage.example/photo.png?token=download&download=photo.png"
      onClose={vi.fn()}
    />);

    const image = await screen.findByRole("img", { name: "Preview of photo.png" });
    expect(screen.queryByText("Document Studio")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    expect(image).toHaveStyle({ transform: "scale(1.25)" });
    expect(signedFileUrl).not.toHaveBeenCalled();
  });

  it("uses the controlled download action for shared previews and respects its limit", async () => {
    const onDownload = vi.fn();
    const props = { file: { name: "photo.png", mime_type: "image/png" },
      sourceUrl: "https://worker.example/api/share/token/preview", onClose: vi.fn(), onDownload };
    const view = render(<FilePreview {...props} downloadInfo="1 of 2 downloads remaining" />);
    const button = await screen.findByRole("button", { name: "Download" });
    fireEvent.click(button);
    expect(onDownload).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("link", { name: /Download/ })).not.toBeInTheDocument();
    view.rerender(<FilePreview {...props} downloadDisabled downloadInfo="0 of 2 downloads remaining" />);
    expect(screen.getByRole("button", { name: "Download" })).toBeDisabled();
  });

  it("provides a clear download-only fallback for spreadsheet formats", async () => {
    render(<FilePreview
      file={{ name: "budget.xls", mime_type: "application/vnd.ms-excel" }}
      sourceUrl="https://storage.example/budget.xls?token=read"
      downloadUrl="https://storage.example/budget.xls?token=download&download=budget.xls"
      onClose={vi.fn()}
    />);

    expect(await screen.findByText(/cannot be previewed in the browser/)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /Download/ })).toHaveLength(2);
  });
});
