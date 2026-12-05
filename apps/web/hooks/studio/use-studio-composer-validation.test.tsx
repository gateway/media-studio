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
    queuePolicies: models.map((model) => ({ model_key: model.key, enabled: true, max_outputs_per_run: 2 })),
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

function pricedValidation(outputCount = 1, credits = 7.9) {
  return Response.json({ ok: true, validation: { state: "ready", pricing_summary: {
    output_count: outputCount, billing_unit: "million_tokens",
    per_output: { estimated_credits: credits, estimated_cost_usd: credits / 200 },
    total: { estimated_credits: credits * outputCount, estimated_cost_usd: credits * outputCount / 200 },
  } } });
}

async function debounceValidation() {
  await act(async () => { await vi.advanceTimersByTimeAsync(180); });
}

it.each([1, 2])("retains the authoritative estimate after submitting %i outputs and unrelated rerenders", async (outputCount) => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>(async (_url, init) => {
    const form = init?.body as FormData;
    return form.get("intent") === "submit"
      ? Response.json({ ok: true, batchId: "existing-batch" })
      : pricedValidation(Number(form.get("output_count")));
  });
  vi.stubGlobal("fetch", fetchMock);
  const { result, rerender } = renderHook(useComposer);
  act(() => {
    result.current.actions.setPrompt("A submarine greenhouse");
    result.current.actions.setOutputCount(outputCount);
  });
  await debounceValidation();
  const credits = outputCount === 1 ? "7.9" : "15.8";
  expect(result.current.derived.estimatedCredits).toBe(credits);
  await act(async () => { await result.current.actions.submitMedia("submit"); });
  expect(result.current.derived.estimatedCredits).toBe(credits);
  expect(result.current.derived.estimatedCostUsd).toBe(outputCount === 1 ? "$0.04" : "$0.08");
  rerender();
  await debounceValidation();
  expect(result.current.derived.estimatedCredits).toBe(credits);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it("invalidates a pending one-output estimate when the output count changes", async () => {
  vi.useFakeTimers();
  let finishPrevious!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishPrevious = resolve; }))
    .mockImplementationOnce(async () => pricedValidation(2));
  vi.stubGlobal("fetch", fetchMock);
  const { result } = renderHook(useComposer);
  act(() => result.current.actions.setPrompt("A greenhouse"));
  await debounceValidation();
  act(() => result.current.actions.setOutputCount(2));
  await act(async () => { finishPrevious(pricedValidation(1)); });
  expect(result.current.derived.estimatedCredits).toBeNull();
  expect(result.current.derived.validationReady).toBe(false);
  await debounceValidation();
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect((fetchMock.mock.calls[1][1]?.body as FormData).get("output_count")).toBe("2");
  expect(result.current.derived.estimatedCredits).toBe("15.8");
});

it("validates edited inputs during submission and keeps their estimate when the old submission resolves", async () => {
  vi.useFakeTimers();
  let finishSubmit!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => pricedValidation())
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishSubmit = resolve; }))
    .mockImplementationOnce(async () => pricedValidation(1, 12));
  vi.stubGlobal("fetch", fetchMock);
  const { result } = renderHook(useComposer);
  act(() => result.current.actions.setPrompt("Original prompt"));
  await debounceValidation();
  let submission!: Promise<void>;
  act(() => { submission = result.current.actions.submitMedia("submit"); });
  await act(async () => { await Promise.resolve(); });
  act(() => result.current.actions.setPrompt("Changed prompt"));
  expect(result.current.derived.estimatedCredits).toBeNull();
  await debounceValidation();
  expect(result.current.derived.estimatedCredits).toBe("12");
  await act(async () => {
    finishSubmit(Response.json({ ok: true }));
    await submission;
  });
  expect(result.current.derived.estimatedCredits).toBe("12");
  expect((fetchMock.mock.calls[2][1]?.body as FormData).get("prompt")).toBe("Changed prompt");
});

it("ignores a late response for the previous model and uses the current model estimate", async () => {
  vi.useFakeTimers();
  let finishPrevious!: (response: Response) => void;
  const fetchMock = vi.fn<typeof fetch>()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => { finishPrevious = resolve; }))
    .mockImplementationOnce(async () => pricedValidation(1, 12));
  vi.stubGlobal("fetch", fetchMock);
  const { result } = renderHook(useComposer);
  act(() => result.current.actions.setPrompt("A greenhouse"));
  await debounceValidation();
  act(() => {
    result.current.actions.setModelKey("gpt-image-2-6-flare-image-to-image");
    result.current.actions.setAttachments([
      { id: "source", kind: "images", referenceId: "existing-reference", previewUrl: "/source.png" },
    ]);
  });
  await debounceValidation();
  expect(result.current.derived.estimatedCredits).toBe("12");
  await act(async () => { finishPrevious(pricedValidation(1)); });
  expect(result.current.derived.estimatedCredits).toBe("12");
  expect((fetchMock.mock.calls[1][1]?.body as FormData).get("model_key")).toBe("gpt-image-2-6-flare-image-to-image");
});

it.each(["unpriced", "invalid", "network-error"])("does not keep the old price when changed inputs yield %s", async (outcome) => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => pricedValidation())
    .mockImplementationOnce(async () => {
      if (outcome === "network-error") throw new Error("Service unavailable");
      return Response.json({ ok: true, validation: { state: outcome === "invalid" ? "invalid" : "ready" } });
    });
  vi.stubGlobal("fetch", fetchMock);
  const { result } = renderHook(useComposer);
  act(() => result.current.actions.setPrompt("Priced request"));
  await debounceValidation();
  expect(result.current.derived.estimatedCredits).toBe("7.9");
  act(() => result.current.actions.setPrompt("Different request"));
  expect(result.current.derived.estimatedCredits).toBeNull();
  await debounceValidation();
  expect(result.current.derived.estimatedCredits).toBeNull();
  expect(result.current.derived.estimatedCostUsd).toBeNull();
  expect(result.current.derived.validationReady).toBe(outcome === "unpriced");
});

it("revalidates a restored draft instead of persisting a price across reloads", async () => {
  vi.useFakeTimers();
  const fetchMock = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => pricedValidation(2))
    .mockImplementationOnce(async () => pricedValidation(2, 12));
  vi.stubGlobal("fetch", fetchMock);
  const first = renderHook(useComposer);
  act(() => {
    first.result.current.actions.setPrompt("Saved greenhouse request");
    first.result.current.actions.setOutputCount(2);
  });
  await debounceValidation();
  expect(first.result.current.derived.estimatedCredits).toBe("15.8");
  first.unmount();
  const second = renderHook(useComposer);
  expect(second.result.current.state.prompt).toBe("Saved greenhouse request");
  expect(second.result.current.derived.estimatedCredits).toBeNull();
  await debounceValidation();
  expect(second.result.current.derived.estimatedCredits).toBe("24");
  expect(second.result.current.derived.estimatedCostUsd).toBe("$0.12");
  expect(fetchMock).toHaveBeenCalledTimes(2);
});
