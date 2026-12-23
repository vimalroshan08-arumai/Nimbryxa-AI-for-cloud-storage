import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OfficeLayoutPreview from "./OfficeLayoutPreview";
import { renderAsync } from "docx-preview";
import { pptxToHtml } from "@jvmr/pptx-to-html";

vi.mock("docx-preview", () => ({
  renderAsync: vi.fn(async (_blob: Blob, body: HTMLElement) => {
    body.innerHTML = '<div class="docx-wrapper"><article class="docx"><h1>Word page</h1></article></div>';
  }),
}));
vi.mock("@jvmr/pptx-to-html", () => ({
  pptxToHtml: vi.fn(async () => ['<section class="slide" onclick="alert(1)"><h2>Presentation slide</h2><script>window.pwned = true</script></section>']),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("OfficeLayoutPreview", () => {
  it("renders DOCX pages in the local layout renderer", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Blob(["private-docx"]), { status: 200 })));

    render(<OfficeLayoutPreview url="https://storage.example/report.docx?token=private" mimeType="application/vnd.openxmlformats-officedocument.wordprocessingml.document" name="report.docx" />);

    expect(await screen.findByRole("heading", { name: "Word page" })).toBeInTheDocument();
    expect(renderAsync).toHaveBeenCalledWith(expect.any(ArrayBuffer), expect.any(HTMLElement), expect.any(HTMLElement), expect.objectContaining({
      breakPages: true,
      renderAltChunks: false,
      useBase64URL: true,
    }));
  });

  it("renders PPTX slides and removes executable markup", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(new Blob(["private-pptx"]), { status: 200 })));

    render(<OfficeLayoutPreview url="https://storage.example/deck.pptx?token=private" mimeType="application/vnd.openxmlformats-officedocument.presentationml.presentation" name="deck.pptx" />);

    expect(await screen.findByRole("heading", { name: "Presentation slide" })).toBeInTheDocument();
    expect(document.querySelector("script")).toBeNull();
    expect(document.querySelector("[onclick]")).toBeNull();
    expect(pptxToHtml).toHaveBeenCalledWith(expect.any(ArrayBuffer), expect.objectContaining({ width: 1280, height: 720, scaleToFit: true }));
  });
});
