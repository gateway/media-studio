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

it("shows only credits while keeping Auto aspect guidance in the tooltip", () => {
  renderEstimate({ estimatedCredits: "7.9", usageBasedPricing: true, generateButtonLabel: "Generate · ~$0.04" });
  expect(screen.getByText("~7.9 credits")).toBeTruthy();
  const estimate = screen.getByText("~7.9 credits").closest(".studio-composer-estimate")!;
  expect(estimate.textContent).toBe("~7.9 credits");
  expect(estimate.getAttribute("title")).toBe("Auto aspect uses a square image for this estimate. Actual cost depends on token usage.");
  expect(estimate.closest(".studio-composer-actions")).toBeNull();
  expect(estimate.nextElementSibling?.contains(screen.getByTestId("studio-generate-button"))).toBe(true);
  expect(screen.getByTestId("studio-generate-button").textContent).toContain("~$0.04");
  expect(screen.queryByRole("status")).toBeNull();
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
