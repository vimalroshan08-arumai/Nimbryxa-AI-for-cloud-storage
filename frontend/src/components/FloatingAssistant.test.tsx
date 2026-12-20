import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import FloatingAssistant from "./FloatingAssistant";

const fetchMock = vi.fn<typeof fetch>();
let originalScrollIntoView: typeof HTMLElement.prototype.scrollIntoView | undefined;

function apiResponse(answer: string) {
  return new Response(JSON.stringify({
    answer,
    sources: [{
      index: 1,
      file_id: "00000000-0000-4000-8000-000000000001",
      file_name: "project-report.pdf",
      page_number: 4,
    }],
  }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  if (originalScrollIntoView) {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: originalScrollIntoView,
    });
  } else {
    delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView;
  }
});

describe("FloatingAssistant", () => {
  it("uses the signed-in session for Tamil questions and keeps cited answers in the panel", async () => {
    const user = userEvent.setup();
    fetchMock
      .mockResolvedValueOnce(apiResponse("The report is dated January."))
      .mockResolvedValueOnce(apiResponse("The project begins in June."));

    render(<FloatingAssistant token="user-access-token" />);
    await user.click(screen.getByRole("button", { name: "Open Ask My Files assistant" }));
    await screen.findByLabelText("Ask a question", {}, { timeout: 10000 });
    await user.selectOptions(screen.getByLabelText("Language"), "ta");
    const questionField = screen.getByLabelText("Ask a question");
    await user.type(questionField, "என் project report எப்போது?");
    await user.click(screen.getByRole("button", { name: "Send question" }));

    expect(await screen.findByText("The report is dated January.")).toBeVisible();
    expect(screen.getByText("[1] project-report.pdf · p. 4")).toBeVisible();
    expect(fetchMock).toHaveBeenNthCalledWith(1, "/api/chat", expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ question: "என் project report எப்போது?", language: "ta" }),
    }));
    const [, request] = fetchMock.mock.calls[0];
    expect(new Headers(request?.headers).get("Authorization")).toBe("Bearer user-access-token");

    await user.click(screen.getByRole("button", { name: "Minimize Ask My Files" }));
    await user.click(screen.getByRole("button", { name: "Restore Ask My Files" }));
    await user.click(screen.getByRole("button", { name: "Close Ask My Files" }));
    await user.click(screen.getByRole("button", { name: "Open Ask My Files assistant" }));
    expect(screen.getByText("The report is dated January.")).toBeVisible();

    await user.type(screen.getByLabelText("Ask a question"), "When does the project begin?");
    await user.click(screen.getByRole("button", { name: "Send question" }));
    expect(await screen.findByText("The project begins in June.")).toBeVisible();
    expect(screen.getByText("என் project report எப்போது?")).toBeVisible();
  });

  it("shows API failures without inventing an answer", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementationOnce(() => new Promise((resolve) => {
      window.setTimeout(() => resolve(new Response(JSON.stringify({
        error: "The AI service is unavailable.",
      }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      })), 150);
    }));

    render(<FloatingAssistant token="user-access-token" />);
    await user.click(screen.getByRole("button", { name: "Open Ask My Files assistant" }));
    await user.type(await screen.findByLabelText("Ask a question"), "Summarize my notes");
    await user.click(screen.getByRole("button", { name: "Send question" }));

    expect(await screen.findByText("Searching documents…")).toBeVisible();
    expect(await screen.findByRole("alert")).toHaveTextContent("The AI service is unavailable.");
    expect(screen.queryByText("The report is dated January.")).not.toBeInTheDocument();
  });
});
