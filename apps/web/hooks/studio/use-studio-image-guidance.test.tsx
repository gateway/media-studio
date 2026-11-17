// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import type {
  MediaAsset,
  MediaModelSummary,
  MediaReference,
} from "@/lib/types";

const file = new File(["original"], "scene.png", { type: "image/png" });
const attachment: AttachmentRecord = {
  id: "scene",
  file,
  kind: "images",
  previewUrl: "data:image/png;base64,thumbnail",
};
const model: MediaModelSummary = {
  key: "edit-capable",
  label: "Edit capable",
  provider_model: "edit-capable",
  task_modes: ["image_edit"],
  studio_image_guidance: { mask: ["gif", "svg"], markup: [] },
};
const mask: ImageGuidance = {
  sourceId: "attachment:scene",
  mode: "mask",
  marks: [],
  png: new Blob(["mask"], { type: "image/png" }),
};

const savedReference: MediaReference = {
  reference_id: "saved-scene",
  kind: "image",
  status: "active",
  stored_path: "reference-media/scene.png",
  stored_url: "/files/reference-media/scene.png",
  sha256: "known",
  file_size_bytes: 8,
  usage_count: 1,
};
const savedDraft = {
  source: "reference:saved-scene",
  mode: "mask",
  revision: "saved-guide-1",
  png_path: "studio-image-drafts/guide.png",
  marks: mask.marks,
};

afterEach(() => vi.unstubAllGlobals());

function guideProps() {
  return {
    orderedInputs: [{ source: "attachment" as const, attachment }],
    attachments: [attachment],
    model,
    output: "png",
    enabled: true,
    appliedSource: null as string | null,
    setAppliedSource: vi.fn(),
    prompt: "Existing instructions",
    setPrompt: vi.fn(),
    retainAttachments: vi.fn(),
  };
}

describe("Studio image guidance", () => {
  it("applies independent role and output capabilities", () => {
    const props = guideProps();
    const { result, rerender } = renderHook(useStudioImageGuidance, {
      initialProps: props,
    });
    expect(result.current.canMask).toBe(true);
    expect(result.current.canMarkup).toBe(true);

    rerender({ ...props, output: "gif" });
    expect(result.current.canMask).toBe(false);
    expect(result.current.canMarkup).toBe(true);

    rerender({
      ...props,
      model: { ...model, studio_image_guidance: { mask: [] } },
    });
    expect(result.current.canMask).toBe(true);
    expect(result.current.canMarkup).toBe(false);

    rerender({
      ...props,
      model: { ...model, studio_image_guidance: undefined },
    });
    expect(result.current.supportsEditor).toBe(false);
  });

  it("saves the raw upload, restores its draft after reopen, and clears guidance without removing the original", async () => {
    const promoteOriginal = vi.fn();
    const updatedDraft = { ...savedDraft, revision: "saved-guide-2" };
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ item: savedReference }))
      .mockResolvedValueOnce(Response.json({ draft: savedDraft }))
      .mockResolvedValueOnce(Response.json({ draft: savedDraft }))
      .mockResolvedValueOnce(Response.json({ draft: updatedDraft }))
      .mockResolvedValueOnce(Response.json({ draft: null }));
    vi.stubGlobal("fetch", fetch);
    const props = { ...guideProps(), promoteOriginal };
    const editor = renderHook(useStudioImageGuidance, { initialProps: props });
    const input = editor.result.current.firstImage;
    if (!input) throw new Error("Expected a staged source");
    expect(input.original).toBe(file);
    act(() => editor.result.current.open(input));
    await act(async () => editor.result.current.apply(mask));
    expect(fetch.mock.calls[0]?.[1].body.get("file")).toBe(file);
    expect(promoteOriginal).toHaveBeenCalledWith(file, savedReference);
    expect(props.setAppliedSource).toHaveBeenCalledWith(input.id);
    expect(fetch.mock.calls[1]?.[0]).toBe(
      "/api/control/image-guidance/reference%3Asaved-scene",
    );
    editor.unmount();

    const restored = {
      ...attachment,
      id: "reference-in-a-new-session",
      file: null,
      referenceId: savedReference.reference_id,
      referenceRecord: savedReference,
    };
    const restoredProps = {
      ...props,
      appliedSource: `attachment:${restored.id}`,
      attachments: [restored],
      orderedInputs: [
        {
          source: "reference" as const,
          reference: savedReference,
          attachmentId: restored.id,
          previewUrl: null,
        },
      ],
    };
    const reopened = renderHook(useStudioImageGuidance, {
      initialProps: restoredProps,
    });
    await act(async () => {});
    expect(reopened.result.current.guidance).toEqual(savedDraft);
    expect(reopened.result.current.excludedFormats).toEqual(["gif", "svg"]);
    expect(reopened.result.current.canSubmit(true)).toBe(true);
    reopened.rerender({
      ...restoredProps,
      model: { ...model, studio_image_guidance: undefined },
    });
    expect(reopened.result.current.guidance).toBeNull();
    expect(reopened.result.current.paused).toBe(true);
    expect(reopened.result.current.canSubmit(true)).toBe(true);
    reopened.rerender(restoredProps);
    expect(reopened.result.current.guidance).toEqual(savedDraft);
    const openedTarget = reopened.result.current.firstImage;
    if (!openedTarget) throw new Error("Expected the attached original");
    await act(async () => reopened.result.current.open(openedTarget));
    expect(reopened.result.current.initial).toEqual(updatedDraft);
    act(() => reopened.result.current.cancel());
    await act(async () => reopened.result.current.clear());
    expect(fetch.mock.calls.at(-1)?.[0]).toContain("?revision=saved-guide-2");
    expect(reopened.result.current.guidance).toBeNull();
    expect(reopened.result.current.firstImage?.original).toBe(
      "/api/control/files/reference-media/scene.png",
    );
  });

  it("rolls back instructions and staged inputs and rejects late uploads on Cancel", async () => {
    const props = guideProps();
    const { result } = renderHook(useStudioImageGuidance, {
      initialProps: props,
    });
    const source = result.current.firstImage;
    if (!source) throw new Error("Expected a staged source");
    const rollbackSource = vi.fn();
    act(() => result.current.open(source, rollbackSource));

    let stageAllowed: (() => boolean) | undefined;
    let finishUpload = () => {};
    let upload = Promise.resolve();
    act(() => {
      upload = result.current.stageFiles((guard) => {
        stageAllowed = guard;
        return new Promise<void>((resolve) => {
          finishUpload = resolve;
        });
      });
    });
    expect(stageAllowed?.()).toBe(true);
    act(() => result.current.cancel());
    expect(stageAllowed?.()).toBe(false);
    expect(props.setPrompt).toHaveBeenCalledWith("Existing instructions");
    expect(props.retainAttachments).toHaveBeenCalledWith(new Set(["scene"]));
    expect(rollbackSource).toHaveBeenCalledOnce();

    await act(async () => {
      finishUpload();
      await upload;
    });
    expect(result.current.source).toBeNull();
  });
});

it("keeps newly applied image guidance when clearing a different draft finishes later", async () => {
  const assets: MediaAsset[] = ["first", "second"].map((id) => ({
    asset_id: id,
    created_at: "2026-11-17T00:00:00Z",
    generation_kind: "image",
    status: "succeeded",
    hero_original_url: `/files/${id}.png`,
  }));
  const firstDraft = { ...savedDraft, source: "asset:first" };
  const secondDraft = {
    ...savedDraft,
    source: "asset:second",
    revision: "second-revision",
  };
  let finishClear = () => {};
  const pendingClear = new Promise<Response>((resolve) => {
    finishClear = () => resolve(Response.json({ draft: null }));
  });
  const fetch = vi.fn(async (url: string, config?: RequestInit) => {
    if (config?.method === "DELETE") return pendingClear;
    if (config?.method === "POST") return Response.json({ draft: secondDraft });
    return Response.json({ draft: url.endsWith("first") ? firstDraft : null });
  });
  vi.stubGlobal("fetch", fetch);

  const { result, rerender } = renderHook(
    ({ asset }) => {
      const [appliedSource, setAppliedSource] = useState<string | null>(
        firstDraft.source,
      );
      return useStudioImageGuidance({
        ...guideProps(),
        orderedInputs: [{ source: "asset", asset }],
        appliedSource,
        setAppliedSource,
      });
    },
    { initialProps: { asset: assets[0] } },
  );
  await act(async () => {});
  expect(result.current.guidance).toEqual(firstDraft);
  act(() => result.current.clear());

  rerender({ asset: assets[1] });
  const secondImage = result.current.firstImage;
  if (!secondImage) throw new Error("Expected the second gallery image");
  await act(async () => result.current.open(secondImage));
  await act(async () =>
    result.current.apply({ ...mask, sourceId: secondImage.id }),
  );
  expect(result.current.guidance).toEqual(secondDraft);
  await act(async () => finishClear());
  expect(result.current.guidance).toEqual(secondDraft);
});
