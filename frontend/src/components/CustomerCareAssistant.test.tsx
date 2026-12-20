import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import AssistantDock from "./AssistantDock";

const apiMocks = vi.hoisted(() => ({
  askSupport: vi.fn(),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/api")>();
  return { ...actual, askSupport: apiMocks.askSupport };
});

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.askSupport.mockResolvedValue({ answer: "Use the Sign In screen to continue." });
});

afterEach(cleanup);

describe("Nimbryxa Support assistant", () => {
  it("keeps the support and Ask My Files panels mutually exclusive", async () => {
    const user = userEvent.setup();
    render(<AssistantDock token="session-token" />);

    await user.click(screen.getByRole("button", { name: "Open Nimbryxa Support" }));
    expect(await screen.findByRole("dialog", { name: "Nimbryxa Support" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open Ask My Files assistant" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Open Ask My Files assistant" }));
    expect(await screen.findByLabelText("Floating Ask My Files assistant")).toBeVisible();
    expect(screen.queryByRole("dialog", { name: "Nimbryxa Support" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open Nimbryxa Support" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Close Ask My Files" }));
    await user.click(screen.getByRole("button", { name: "Open Nimbryxa Support" }));
    expect(await screen.findByRole("dialog", { name: "Nimbryxa Support" })).toBeVisible();
  });

  it("shows built-in help and retains support history until cleared", async () => {
    const user = userEvent.setup();
    render(<AssistantDock />);

    await user.click(screen.getByRole("button", { name: "Open Nimbryxa Support" }));
    expect(screen.getByText("Hi! How can I help you with Nimbryxa AI today?")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "How do I upload files?" }));
    expect(screen.getByText(/In My files, choose New → Upload files/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Close Nimbryxa Support" }));
    await user.click(screen.getByRole("button", { name: "Open Nimbryxa Support" }));
    expect(screen.getByText(/In My files, choose New → Upload files/)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Clear support chat" }));
    expect(screen.queryByText(/In My files, choose New → Upload files/)).not.toBeInTheDocument();
    expect(screen.getByText("Hi! How can I help you with Nimbryxa AI today?")).toBeVisible();
    expect(apiMocks.askSupport).not.toHaveBeenCalled();
  });

  it("uses the support API for custom questions and falls back to help topics on errors", async () => {
    const user = userEvent.setup();
    render(<AssistantDock />);

    await user.click(screen.getByRole("button", { name: "Open Nimbryxa Support" }));
    await user.selectOptions(screen.getByLabelText("Support response language"), "ta");
    const input = screen.getByRole("textbox", { name: "Message Nimbryxa Support" });
    await user.type(input, "Where do I find settings?");
    await user.click(screen.getByRole("button", { name: "Send message" }));

    expect(await screen.findByText("Use the Sign In screen to continue.")).toBeVisible();
    expect(apiMocks.askSupport).toHaveBeenCalledWith("Where do I find settings?", "ta");

    apiMocks.askSupport.mockRejectedValueOnce(Object.assign(new Error("Too many requests."), { status: 429 }));
    await user.type(input, "Can you help me with another question?");
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("temporarily rate-limited");
    expect(screen.getByRole("button", { name: "கடவுச்சொல்லை மீட்டமைப்பது எப்படி?" })).toBeVisible();
  });
});
