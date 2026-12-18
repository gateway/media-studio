// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StudioGuidanceSubmitNote } from "./studio-image-guidance-composer";
import type { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import type { MediaValidationResponse } from "@/lib/types";

afterEach(cleanup);
const editor = { guidance: { mode: "markup" }, policy: { brushPair: true } } as ReturnType<typeof useStudioImageGuidance>;
it("reviews the actual normalized ordinary pair and submitted instruction without changing the editable prompt", () => {
  const validation = { normalized_request: { images: [
    { path: "/workspace/data/studio-image-job-inputs/clean-original.png" },
    { path: "/workspace/data/studio-image-job-inputs/brush-revision.png" },
  ], final_prompt_used: "Turn the marked sail green. Edit image 1. Image 2 is a guide only." } } as MediaValidationResponse;
  render(<StudioGuidanceSubmitNote editor={editor} validation={validation} />);
  expect(screen.getByRole("img", { name: "Submitted clean image" }).getAttribute("src")).toBe("/api/control/files/studio-image-job-inputs/clean-original.png");
  expect(screen.getByRole("img", { name: "Submitted marked copy" }).getAttribute("src")).toBe("/api/control/files/studio-image-job-inputs/brush-revision.png");
  expect(screen.getByText(/Turn the marked sail green/)).toBeTruthy();
  expect(screen.getByText(/Brush marks point to the change/)).toBeTruthy();
});
it("keeps the actual-pair review pending until validation supplies both images", () => {
  render(<StudioGuidanceSubmitNote editor={editor} validation={null} />);
  expect(screen.getByText(/Validate to preview the actual image pair/)).toBeTruthy();
  expect(screen.queryAllByRole("img")).toHaveLength(0);
});
