// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import type { ComposerStatusMessage } from "@/lib/media-studio-contract";
import type { MediaModelSummary } from "@/lib/types";
import { useStudioComposer } from "./use-studio-composer";

const models = [
  {
    key: "gpt-image-2-text-to-image",
    generation_kind: "image",
    studio_exposed: true,
    input_patterns: ["prompt_only"],
    defaults: {},
  },
  {
    key: "gpt-image-2-6-flare-image-to-image",
    generation_kind: "image",
    studio_exposed: true,
    input_patterns: ["image_edit"],
    image_inputs: { required_min: 1, required_max: 16 },
    defaults: { output_format: "png", aspect_ratio: "auto", resolution: "1K", background: "auto", quality: "medium" },
  },
] as MediaModelSummary[];
const empty: never[] = [];
const callbacks = {
  setOptimisticBatches: vi.fn(),
  setLocalJobs: vi.fn(),
  upsertBatch: vi.fn(),
  pollJob: vi.fn(),
  pollBatch: vi.fn(),
  showActivity: vi.fn(),
  refreshCreditBalance: vi.fn(),
};
function useComposer() {
  const [sourceAssetId, setSourceAssetId] = useState<string | number | null>(
    null,
  );
  const [formMessage, setFormMessage] = useState<ComposerStatusMessage | null>(
    null,
  );
  return useStudioComposer({
    models,
    presets: empty,
    prompts: empty,
    enhancementConfigs: empty,
    queueSettings: null,
    queuePolicies: empty,
    pricingSnapshot: {
      rules: [{ model_key: "gpt-image-2-6-flare-image-to-image", billing_unit: "million_tokens" }],
    },
    localBatches: empty,
    localAssets: empty,
    favoriteAssets: null,
    projectId: null,
    sourceAssetId,
    setSourceAssetId,
    formMessage,
    setFormMessage,
    ...callbacks,
  });
}

afterEach(() => {
  cleanup();
  writeStudioComposerDraft(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("debounces changed input for 180ms without retriggering on callback identities or validation responses", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>(async () =>
    Response.json({ ok: true, validation: { estimated_credits: 3 } }),
  );
  vi.stubGlobal("fetch", fetchMock);
  const { result, rerender, unmount } = renderHook(useComposer);
  act(() => result.current.actions.setPrompt("First prompt"));
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  act(() => result.current.actions.setPrompt("Current prompt"));
  rerender();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(179);
  });
  expect(fetchMock).not.toHaveBeenCalled();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(fetchMock).toHaveBeenCalledOnce();
  expect((fetchMock.mock.calls[0][1]?.body as FormData).get("prompt")).toBe(
    "Current prompt",
  );
  expect((fetchMock.mock.calls[0][1]?.body as FormData).get("intent")).toBe(
    "validate",
  );
  rerender();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(fetchMock).toHaveBeenCalledOnce();
  act(() => result.current.actions.setPrompt("Do not validate after close"));
  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(500);
  });
  expect(fetchMock).toHaveBeenCalledOnce();
});


it("blocks missing image inputs, restores token estimation with a reference, and clears it when removed", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>(async () => Response.json({
    ok: true,
    validation: {
      state: "ready",
      pricing_summary: {
        billing_unit: "million_tokens",
        total: { estimated_credits: 7.9, estimated_cost_usd: 0.0395 },
      },
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
  const { result } = renderHook(useComposer);
  act(() => {
    result.current.actions.setModelKey("gpt-image-2-6-flare-image-to-image");
    result.current.actions.setPrompt("Preserve the existing image composition.");
  });
  const message = "Add a source image before generating with this image-to-image model.";
  expect(result.current.derived.missingRequiredInputError).toBe(message);
  expect(result.current.derived.canSubmit).toBe(false);
  expect(result.current.derived.usageBasedPricing).toBe(true);
  expect(result.current.derived.estimatedCredits).toBeNull();
  expect(result.current.derived.generateButtonLabel).toBe("Generate");
  await act(async () => { await vi.advanceTimersByTimeAsync(180); });
  expect(fetchMock).not.toHaveBeenCalled();
  // The existing submit guard also protects keyboard/programmatic submission.
  await act(async () => { await result.current.actions.submitMedia("submit"); });
  expect(fetchMock).not.toHaveBeenCalled();

  act(() => result.current.actions.setAttachments([
    { id: "source", kind: "images", referenceId: "existing-reference", previewUrl: "/source.png" },
  ]));
  expect(result.current.derived.missingRequiredInputError).toBeNull();
  expect(result.current.derived.canSubmit).toBe(true);
  await act(async () => { await vi.advanceTimersByTimeAsync(180); });
  expect(fetchMock).toHaveBeenCalledOnce();
  const form = fetchMock.mock.calls[0][1]?.body as FormData;
  expect(form.get("intent")).toBe("validate");
  expect(JSON.parse(String(form.get("attachment_manifest")))[0].reference_id).toBe("existing-reference");
  expect(result.current.derived.generateButtonLabel).toBe("Generate");
  expect(result.current.derived.estimatedCostUsd).toBe("$0.04");
  expect(result.current.derived.estimatedCredits).toBe("7.9");

  act(() => result.current.actions.setAttachments([]));
  expect(result.current.derived.missingRequiredInputError).toBe(message);
  expect(result.current.derived.canSubmit).toBe(false);
  expect(result.current.derived.estimatedCredits).toBeNull();
  await act(async () => { await vi.advanceTimersByTimeAsync(180); });
  expect(fetchMock).toHaveBeenCalledOnce();

  act(() => result.current.actions.setModelKey("gpt-image-2-text-to-image"));
  expect(result.current.derived.missingRequiredInputError).toBeNull();
  expect(result.current.derived.canSubmit).toBe(true);
  expect(result.current.state.prompt).toBe("Preserve the existing image composition.");
});
