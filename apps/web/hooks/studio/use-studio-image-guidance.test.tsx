// @vitest-environment jsdom

import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { useStudioImageGuidance } from "@/hooks/studio/use-studio-image-guidance";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { ImageGuidance } from "@/lib/studio-image-editor-marks";
import type { MediaModelSummary } from "@/lib/types";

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

function guideProps() {
  return {
    orderedInputs: [{ source: "attachment" as const, attachment }],
    attachments: [attachment],
    model,
    output: "png",
    enabled: true,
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

  it("keeps the original upload, blocks submission, and drops guidance when its target is detached", () => {
    const props = guideProps();
    const { result, rerender } = renderHook(useStudioImageGuidance, {
      initialProps: props,
    });
    expect(result.current.target?.original).toBe(file);
    expect(result.current.canSubmit(true)).toBe(true);

    act(() => result.current.apply(mask));
    expect(result.current.excludedFormats).toEqual(["gif", "svg"]);
    expect(result.current.canSubmit(true)).toBe(false);

    rerender({ ...props, attachments: [], orderedInputs: [] });
    expect(result.current.guidance).toBeNull();
    expect(result.current.canSubmit(true)).toBe(true);
  });

  it("rolls back instructions and staged inputs and rejects late uploads on Cancel", async () => {
    const props = guideProps();
    const { result } = renderHook(useStudioImageGuidance, {
      initialProps: props,
    });
    const source = result.current.target;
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
