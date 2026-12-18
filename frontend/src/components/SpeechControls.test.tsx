import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SpeechControls from "./SpeechControls";

describe("SpeechControls", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("explains when a Tamil voice is not installed", () => {
    const speech = {
      getVoices: () => [],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      cancel: vi.fn(),
    } as unknown as SpeechSynthesis;
    vi.stubGlobal("speechSynthesis", speech);
    vi.stubGlobal("SpeechSynthesisUtterance", vi.fn());

    render(<SpeechControls text="வணக்கம்" language="ta" />);
    fireEvent.click(screen.getByRole("button", { name: "Play speech" }));

    expect(screen.getByText(/No Tamil voice is installed/)).toBeInTheDocument();
  });

  it("reports missing browser speech support instead of failing silently", () => {
    vi.stubGlobal("speechSynthesis", undefined);
    vi.stubGlobal("SpeechSynthesisUtterance", undefined);
    render(<SpeechControls text="Hello" language="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Play speech" }));

    expect(screen.getByText(/Speech synthesis is not available/)).toBeInTheDocument();
  });
});
