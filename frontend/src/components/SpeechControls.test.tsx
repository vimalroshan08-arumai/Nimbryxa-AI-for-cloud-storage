import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SpeechControls from "./SpeechControls";

describe("SpeechControls", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as Window & { speechSynthesis?: SpeechSynthesis }).speechSynthesis;
  });

  it("explains when a Tamil voice is not installed", () => {
    const speech = {
      getVoices: () => [],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      cancel: vi.fn(),
    } as unknown as SpeechSynthesis;
    Object.defineProperty(window, "speechSynthesis", { configurable: true, value: speech });

    render(<SpeechControls text="வணக்கம்" language="ta" />);
    fireEvent.click(screen.getByRole("button", { name: "Play speech" }));

    expect(screen.getByText(/No Tamil voice is installed/)).toBeInTheDocument();
  });

  it("reports missing browser speech support instead of failing silently", () => {
    render(<SpeechControls text="Hello" language="en" />);
    fireEvent.click(screen.getByRole("button", { name: "Play speech" }));

    expect(screen.getByText(/Speech synthesis is not available/)).toBeInTheDocument();
  });
});
