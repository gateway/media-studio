// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { studioLayerComposerAction } from "@/hooks/studio/use-studio-layer-composer";
import type { MediaModelSummary } from "@/lib/types";
import StudioLayerEditor from "./studio-layer-editor";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import type { MediaReference } from "@/lib/types";

const mocks = vi.hoisted(() => ({
  export: vi.fn(),
  save: vi.fn(),
  stage: vi.fn(),
  close: vi.fn(),
}));
vi.mock("./studio-layer-editor-canvas", () => ({
  StudioLayerEditorCanvas: () => <div>Canvas</div>,
}));
vi.mock("@/lib/studio-layer-export", async (original) => ({
  ...(await original<object>()),
  exportLayerStack: mocks.export,
}));
vi.mock("@/lib/studio-image-guidance-storage", () => ({
  registerGuidanceOriginal: mocks.save,
}));
vi.mock("@/hooks/studio/use-studio-layer-images", () => ({
  useStudioLayerImages: () => ({
    images: new Map(
      Array.from({ length: 3 }, (_, i) => [
        `id-${i}`,
        { width: 1024, height: 1024, thumbnail: `/thumb-${i}.png` },
      ]),
    ),
    error: "",
    source: {},
    sourceError: "",
  }),
}));
const reference = {
  reference_id: "new-copy",
  kind: "image",
  stored_path: "references/new-copy.png",
  mime_type: "image/png",
} as MediaReference;
beforeEach(() => {
  mocks.export.mockResolvedValue(new Blob(["PNG"], { type: "image/png" }));
  mocks.save.mockResolvedValue(reference);
});
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});
function open(replacesDraft = false) {
  return render(
    <StudioLayerEditor
      group={layerGroup()}
      sourceUrl="/original.png"
      onClose={mocks.close}
      composer={{
        replacesDraft,
        modelLabel: "Nano Banana 3 Image",
        unavailableReason: null,
        onStage: mocks.stage,
      }}
    />,
  );
}
const save = () =>
  screen.getByRole("button", { name: "Save copy", exact: true });
const use = () =>
  screen.getByRole("button", { name: "Use in Composer", exact: true });

it("saves one copy during repeated clicks, freezes edits while saving, and reuses the copy for Composer", async () => {
  let resolve!: (value: MediaReference) => void;
  mocks.save.mockImplementationOnce(
    () =>
      new Promise<MediaReference>((done) => {
        resolve = done;
      }),
  );
  open();
  const dialog = screen.getByRole("dialog");
  fireEvent.keyDown(dialog, { key: "ArrowRight", shiftKey: true });
  const saveButton = save();
  fireEvent.click(saveButton);
  fireEvent.click(saveButton);
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  const layers = mocks.export.mock.calls[0][0];
  expect(layers[1].transform).toEqual({ x: 10, y: 0, scale: 1 });
  fireEvent.keyDown(dialog, { key: "ArrowRight" });
  expect(
    screen
      .getByRole("button", { name: "Back to Studio" })
      .hasAttribute("disabled"),
  ).toBe(true);
  expect(use().hasAttribute("disabled")).toBe(true);
  expect(
    screen.getByRole("button", { name: "Hide Mug" }).hasAttribute("disabled"),
  ).toBe(true);
  expect(mocks.export).toHaveBeenCalledOnce();
  expect(mocks.save.mock.calls[0][0]).toMatchObject({
    name: "Layer arrangement.png",
    type: "image/png",
  });
  await act(async () => resolve(reference));
  expect(
    screen.getByRole("button", { name: "Copy saved" }).hasAttribute("disabled"),
  ).toBe(true);
  fireEvent.click(use());
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledWith(reference));
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(mocks.export).toHaveBeenCalledOnce();
  expect(mocks.close).not.toHaveBeenCalled();
});

it("retains edits and retries both PNG and library-save failures", async () => {
  mocks.export.mockRejectedValueOnce(new Error("PNG failed. Try again."));
  mocks.save.mockRejectedValueOnce(
    new Error("Library unavailable. Try again."),
  );
  open();
  fireEvent.click(screen.getByRole("button", { name: "Hide Background" }));
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain("PNG failed"),
  );
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "Library unavailable",
    ),
  );
  expect(screen.getByRole("button", { name: "Show Background" })).toBeTruthy();
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Copy saved" })).toBeTruthy(),
  );
  expect(
    mocks.export.mock.calls.every(
      ([layers]) =>
        layers.find((layer: { id: string }) => layer.id === "id-0").visible ===
        false,
    ),
  ).toBe(true);
  expect(mocks.save).toHaveBeenCalledTimes(2);
});

it("protects a filled draft before exporting, cancels without writes, and explicitly confirms replacement", async () => {
  open(true);
  fireEvent.click(use());
  const confirmation = screen.getByRole("alertdialog", {
    name: "Replace Composer draft?",
  });
  expect(confirmation.textContent).toContain(
    "current prompt, references and options will be replaced",
  );
  expect(confirmation.textContent).toContain("Nano Banana 3 Image");
  expect(screen.getByRole("dialog").hasAttribute("inert")).toBe(true);
  expect(document.activeElement).toBe(confirmation);
  fireEvent.click(within(confirmation).getByRole("button", { name: "Cancel" }));
  expect(mocks.export).not.toHaveBeenCalled();
  expect(mocks.save).not.toHaveBeenCalled();
  expect(mocks.stage).not.toHaveBeenCalled();
  fireEvent.click(use());
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Use in Composer",
    }),
  );
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledWith(reference));
});

it("warns before closing unsaved changes, preserves edits on Cancel, and removes the warning after Save copy", async () => {
  open();
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
  const unload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  expect(unload.defaultPrevented).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Back to Studio" }));
  expect(
    screen.getByRole("alertdialog", { name: "Discard image edits?" }),
  ).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(mocks.close).not.toHaveBeenCalled();
  fireEvent.click(save());
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Copy saved" })).toBeTruthy(),
  );
  const savedUnload = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(savedUnload);
  expect(savedUnload.defaultPrevented).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Back to Studio" }));
  expect(mocks.close).toHaveBeenCalledOnce();
});

it("disables both export actions for Original or empty visibility, then permits recovery", () => {
  open();
  fireEvent.click(
    screen.getByRole("button", { name: "Original", exact: true }),
  );
  expect(save().hasAttribute("disabled")).toBe(true);
  expect(use().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Original", exact: true }));
  for (const label of ["Mug", "Ball", "Background"])
    fireEvent.click(screen.getByRole("button", { name: `Hide ${label}` }));
  expect(save().hasAttribute("disabled")).toBe(true);
  expect(use().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Show Mug" }));
  expect(save().hasAttribute("disabled")).toBe(false);
});

it("keeps a saved copy after Composer fails and retries the handoff without another upload", async () => {
  mocks.stage.mockImplementationOnce(() => {
    throw new Error("Composer unavailable");
  });
  open();
  fireEvent.click(use());
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toContain(
      "Composer unavailable",
    ),
  );
  expect(screen.getByRole("button", { name: "Copy saved" })).toBeTruthy();
  fireEvent.click(use());
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledTimes(2));
  expect(mocks.save).toHaveBeenCalledOnce();
  expect(mocks.export).toHaveBeenCalledOnce();
});

it("asks again if a draft finishes restoring while the layout is saving", async () => {
  let resolve!: (value: MediaReference) => void;
  mocks.save.mockImplementationOnce(
    () =>
      new Promise<MediaReference>((done) => {
        resolve = done;
      }),
  );
  const { rerender } = open();
  fireEvent.click(use());
  await waitFor(() => expect(mocks.save).toHaveBeenCalledOnce());
  rerender(
    <StudioLayerEditor
      group={layerGroup()}
      sourceUrl="/original.png"
      onClose={mocks.close}
      composer={{
        replacesDraft: true,
        unavailableReason: null,
        onStage: mocks.stage,
      }}
    />,
  );
  await act(async () => resolve(reference));
  expect(
    screen.getByRole("alertdialog", { name: "Replace Composer draft?" }),
  ).toBeTruthy();
  expect(mocks.stage).not.toHaveBeenCalled();
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "Use in Composer",
    }),
  );
  await waitFor(() => expect(mocks.stage).toHaveBeenCalledWith(reference));
  expect(mocks.save).toHaveBeenCalledOnce();
});

it("initializes the gallery picker to GPT without NB3 and names GPT in the replacement confirmation", async () => {
  const gpt = { key: "gpt-image-2.6", label: "GPT Image 2.6", generation_kind: "image", image_inputs: { required_max: 16 }, studio_image_guidance: { mask: [], markup: [] } } as MediaModelSummary;
  const setModelKey = vi.fn();
  const setAttachments = vi.fn();
  const composer = studioLayerComposerAction({ models: [gpt],
    draft: { modelKey: gpt.key, prompt: "Keep my draft", busyState: null, selectedPresetId: "", selectedPromptIds: [], attachments: [], presetSlotStates: {}, presetInputValues: {}, optionValues: {} } as Parameters<typeof studioLayerComposerAction>[0]["draft"],
    sourceAssetId: null, clearComposer: vi.fn(), setModelKey, setOptionValues: vi.fn(), setAttachments, setFormMessage: vi.fn() });
  render(<StudioLayerEditor group={layerGroup()} sourceUrl="/original.png" onClose={mocks.close} composer={composer} />);
  expect((screen.getByRole("combobox", { name: "Preview model" }) as HTMLSelectElement).value).toBe(gpt.key);
  expect((use() as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(use());
  const confirmation = screen.getByRole("alertdialog", { name: "Replace Composer draft?" });
  expect(confirmation.textContent).toContain("image 1 in GPT Image 2.6");
  expect(confirmation.textContent).not.toContain("Nano Banana");
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(within(confirmation).getByRole("button", { name: "Use in Composer" }));
  await waitFor(() => expect(setModelKey).toHaveBeenCalledWith(gpt.key));
  expect(setAttachments.mock.calls[0][0][0].referenceId).toBe(reference.reference_id);
});

it("keeps the gallery Save copy and Use in Composer actions in the header with accessible names", () => {
  open();
  const header = screen.getByRole("banner");
  expect(header.contains(save())).toBe(true);
  expect(header.contains(use())).toBe(true);
  expect(use().getAttribute("aria-label")).toBe("Use in Composer");
  expect(document.querySelector(".studio-shared-editor footer")).toBeNull();
});
