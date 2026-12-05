// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioComposerControls } from "./studio-composer-controls";

afterEach(cleanup);

function renderEstimate(overrides: Partial<Parameters<typeof StudioComposerControls>[0]> = {}) {
  render(<StudioComposerControls
    structuredPresetActive={false}
    openPicker={null}
    modelKey="gpt-image-2-6-flare-image-to-image"
    showEstimate
    modelMaxOutputs={1}
    outputCount={1}
    compactOptionEntries={[]}
    optionValues={{ aspect_ratio: "auto" }}
    canSubmit
    generateButtonLabel="Generate"
    onOpenPickerChange={vi.fn()}
    onOutputCountChange={vi.fn()}
    onOptionChange={vi.fn()}
    onClear={vi.fn()}
    onSubmit={vi.fn()}
    {...overrides}
  />);
}

it.each([
  [true, null],
  [true, "7.9"],
  [false, null],
  [false, "7.9"],
] as const)("shows input guidance with showEstimate=%s and credits=%s", (showEstimate, estimatedCredits) => {
  const message = "Add a source image before generating with this image-to-image model.";
  renderEstimate({ showEstimate, inputError: message, estimatedCredits, usageBasedPricing: true, canSubmit: false });
  expect(screen.getByRole("status").textContent).toBe(message);
  expect(screen.getByRole("status").closest(".studio-composer-actions")).toBeNull();
  expect(screen.getByRole("status").nextElementSibling?.contains(screen.getByTestId("studio-generate-button"))).toBe(true);
  expect(screen.getByRole("status").hasAttribute("title")).toBe(false);
  expect(screen.queryByText("Usage-based pricing")).toBeNull();
  expect(screen.queryByText("~7.9 credits")).toBeNull();
  expect((screen.getByTestId("studio-generate-button") as HTMLButtonElement).disabled).toBe(true);
});

it.each([
  [true, "Usage-based pricing"],
  [false, "Estimate unavailable"],
] as const)("retains the genuine no-estimate fallback for usageBased=%s", (usageBasedPricing, label) => {
  renderEstimate({ usageBasedPricing });
  expect(screen.getByText(label)).toBeTruthy();
  expect(screen.queryByRole("status")).toBeNull();
  expect((screen.getByTestId("studio-generate-button") as HTMLButtonElement).disabled).toBe(false);
});

it("shows credits and currency separately from Generate while keeping Auto aspect guidance", () => {
  const onSubmit = vi.fn();
  renderEstimate({ estimatedCredits: "7.9", usageBasedPricing: true, estimatedPrice: "$0.04", onSubmit });
  expect(screen.getByText("~7.9 credits")).toBeTruthy();
  const estimate = screen.getByText("~7.9 credits").closest(".studio-composer-estimate")!;
  expect(estimate.textContent).toContain("Estimated Price ~$0.04");
  expect(estimate.getAttribute("title")).toBe("Auto aspect uses a square image for this estimate. Actual cost depends on token usage.");
  expect(estimate.closest(".studio-composer-actions")).toBeNull();
  expect(estimate.nextElementSibling?.contains(screen.getByTestId("studio-generate-button"))).toBe(true);
  expect(screen.getByTestId("studio-generate-button").textContent).toBe("Generate");
  screen.getByTestId("studio-generate-button").click();
  expect(onSubmit).toHaveBeenCalledOnce();
  expect(screen.queryByRole("status")).toBeNull();
});

it("retains a currency estimate when credits are unavailable", () => {
  renderEstimate({ estimatedPrice: "$0.12" });
  expect(screen.getByText("$0.12")).toBeTruthy();
  expect(screen.getByText("Estimate unavailable")).toBeTruthy();
});

it("does not invent a price for a credits-only estimate", () => {
  renderEstimate({ estimatedCredits: "24" });
  expect(screen.getByText("~24 credits")).toBeTruthy();
  expect(screen.getByText("Unavailable")).toBeTruthy();
});

it("preserves the submitting label and disabled action independently of the estimate", () => {
  renderEstimate({ estimatedCredits: "7.9", estimatedPrice: "$0.04", canSubmit: false, generateButtonLabel: "Generating..." });
  expect(screen.getByTestId("studio-generate-button").textContent).toBe("Generating...");
  expect((screen.getByTestId("studio-generate-button") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("$0.04")).toBeTruthy();
});


it.each([
  "Preset details are still loading.",
  "Use either frames or references. Remove one group before generating.",
])("shows the actual guard message without rewriting its action: %s", (inputError) => {
  renderEstimate({ inputError, canSubmit: false });
  expect(screen.getByRole("status").textContent).toBe(inputError);
  expect(screen.queryByText("Add required inputs")).toBeNull();
  expect((screen.getByTestId("studio-generate-button") as HTMLButtonElement).disabled).toBe(true);
});
