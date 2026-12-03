// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { MediaStudio } from "@/components/media-studio";
import type StudioImageEditorDialog from "@/components/studio/studio-image-editor-dialog";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import { readStudioComposerDraft, writeStudioComposerDraft } from "@/lib/studio-composer-draft";
import { readDraftFiles, updateDraftFiles } from "@/lib/studio-composer-draft-files";
import type {
  MediaAsset,
  MediaModelSummary,
  MediaReference,
  MediaPreset,
} from "@/lib/types";

const savedFiles = vi.hoisted(() => new Map<string, File>());

vi.mock("@/lib/studio-composer-draft-files", () => ({
  readDraftFiles: vi.fn(async (ids: string[]) =>
    new Map([...savedFiles].filter(([id]) => ids.includes(id))),
  ),
  updateDraftFiles: vi.fn(async (added: Map<string, File>, removed: string[]) => {
    added.forEach((file, id) => savedFiles.set(id, file));
    removed.forEach((id) => savedFiles.delete(id));
  }),
}));

vi.mock("next/navigation", () => ({
  usePathname: () => "/studio",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/studio-composer-file-utils", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/lib/studio-composer-file-utils")
  >()),
  buildAttachmentPreviewUrl: async (file: File) => URL.createObjectURL(file),
}));

vi.mock("@/components/studio/studio-image-editor-dialog", () => ({
  default: function Editor({
    source,
    initial,
    prompt,
    references,
    onPromptChange,
    onApply,
    onCancel,
  }: ComponentProps<typeof StudioImageEditorDialog>) {
    return (
      <section role="dialog" aria-label="Edit image">
        <p>{source.label}</p>
        <p>{initial?.revision ?? "No saved draft"}</p>
        {references}
        <label>
          Edit instructions
          <textarea
            value={prompt}
            onChange={(event) => onPromptChange(event.target.value)}
          />
        </label>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            onApply({
              sourceId: source.id,
              mode: "mask",
              marks: [],
              png: new Blob(["new guide"], { type: "image/png" }),
            }).catch(console.error);
          }}
        >
          Apply
        </button>
      </section>
    );
  },
}));

function galleryImage(id: string): MediaAsset {
  return {
    asset_id: id,
    created_at: "2026-11-11T00:00:00Z",
    generation_kind: "image",
    status: "succeeded",
    prompt_summary: id,
    hero_original_url: `/files/${id}.png`,
    hero_thumb_url: `/files/${id}.png`,
  };
}

const model: MediaModelSummary = {
  key: "edit-capable",
  label: "Edit capable",
  provider_model: "edit-capable",
  generation_kind: "image",
  task_modes: ["image_edit"],
  input_patterns: ["image_edit"],
  image_inputs: { required_min: 1, required_max: 3 },
  studio_image_guidance: { mask: [] },
};
const original = galleryImage("original");
const replacement = galleryImage("replacement");
const savedDraft = {
  source: "asset:original",
  revision: "original saved draft",
  mode: "mask",
  marks: [],
  png_path: "studio-image-drafts/original.png",
};

const libraryImage: MediaReference = {
  reference_id: "library-image",
  kind: "image",
  status: "ready",
  original_filename: "library.png",
  stored_path: "references/library.png",
  stored_url: "/api/control/files/references/library.png",
  sha256: "test",
  file_size_bytes: 4,
  usage_count: 0,
};
const libraryDraft = { ...savedDraft, source: "reference:library-image" };

function upload(id: string): AttachmentRecord {
  return {
    id,
    file: new File(["image"], `${id}.png`, { type: "image/png" }),
    kind: "images",
    previewUrl: null,
  };
}

function mockLibraryResponse(path: string) {
  if (path.startsWith("/api/control/media-assets?")) return Response.json({ ok: true, assets: [] });
  if (path.startsWith("/api/control/reference-media?")) return Response.json({ ok: true, items: [libraryImage] });
  return null;
}

function mockDraftRequests(failedSource?: string) {
  const drafts = new Map(
    [savedDraft, libraryDraft].map((draft) => [draft.source, draft]),
  );
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const path = String(input);
      if (path === "/api/control/files/replacement.png?inline=1") {
        return new Response("gallery image", {
          headers: { "content-type": "image/png" },
        });
      }
      const libraryResponse = mockLibraryResponse(path);
      if (libraryResponse) return libraryResponse;
      const prefix = "/api/control/image-guidance/";
      if (!path.startsWith(prefix)) return new Response(null, { status: 404 });
      const source = decodeURIComponent(path.slice(prefix.length));
      if (source === failedSource)
        return Response.json({ error: "Draft unavailable" }, { status: 500 });
      if (init?.method === "POST") {
        drafts.set(source, {
          ...savedDraft,
          source,
          revision: "replacement saved draft",
        });
      }
      return Response.json({ draft: drafts.get(source) ?? null });
    });
}

function renderStudio(
  source: MediaAsset | null,
  attachments: AttachmentRecord[],
  prompt = "Use the color from image 2",
  imageGuidanceTargetId?: string,
  currentModel = model,
  overrides: Partial<ComponentProps<typeof MediaStudio>> = {},
) {
  vi.stubGlobal("innerHeight", 1080);
  vi.stubGlobal("localStorage", window.sessionStorage);
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  let preview = 0;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL(file: File) {
        return `blob:${file.name}-${++preview}`;
      }
      static revokeObjectURL = vi.fn();
    },
  );
  writeStudioComposerDraft({
    sourceAssetId: source?.asset_id ?? null,
    imageGuidanceTargetId,
    stagedSourceAssetSnapshot: source,
    modelKey: currentModel.key,
    selectedPresetId: "",
    selectedPromptIds: [],
    prompt,
    presetInputValues: {},
    presetSlotStates: {},
    optionValues: {},
    attachments,
    outputCount: 1,
    lastNanoPresetModelKey: "",
  });
  return mountStudio(currentModel, overrides);
}

function mountStudio(currentModel = model, overrides: Partial<ComponentProps<typeof MediaStudio>> = {}) {
  return render(
    <MediaStudio
      apiHealthy
      immersive
      models={[currentModel]}
      presets={[]}
      prompts={[]}
      enhancementConfigs={[]}
      queueSettings={null}
      queuePolicies={[]}
      projects={[]}
      batches={[]}
      jobs={[]}
      assets={[original, replacement]}
      latestAsset={null}
      {...overrides}
    />,
  );
}

function editFromInspector() {
  const inspector = screen.getByRole("dialog", { name: "Image details" });
  const edit = within(inspector).getByRole("button", { name: "Edit image" });
  edit.focus();
  fireEvent.click(edit);
  return edit;
}

function inspectGalleryImage(asset: MediaAsset) {
  fireEvent.click(
    screen.getByRole("button", {
      name: `Inspect image: ${asset.prompt_summary}`,
    }),
  );
}

function clickEdit(asset: MediaAsset) {
  inspectGalleryImage(asset);
  return editFromInspector();
}

function useImageFromInspector() {
  const inspector = screen.getByRole("dialog", { name: "Image details" });
  const useImage = within(inspector).getByRole("button", { name: "Use image" });
  useImage.focus();
  fireEvent.click(useImage);
  return useImage;
}

function replacementDialog() {
  return screen.getByRole("alertdialog", { name: "Replace image 1?" });
}

function confirmReplacement() {
  fireEvent.click(
    within(replacementDialog()).getByRole("button", {
      name: "Replace and edit",
    }),
  );
}

function editorDialog() {
  return screen.findByRole("dialog", { name: "Edit image" });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.mocked(readDraftFiles).mockReset();
  vi.mocked(updateDraftFiles).mockReset();
  vi.unstubAllGlobals();
  delete window.__mediaStudioComposerDraft;
  window.sessionStorage.clear();
  savedFiles.clear();
});

it.each([
  { name: "disabled target", hasEnabledAlternative: false, enabledKeys: [model.key, "enabled-text-model"], hidden: false },
  { name: "enabled alternative", hasEnabledAlternative: true, enabledKeys: [model.key, "enabled-text-model"], hidden: false },
  { name: "all models disabled", hasEnabledAlternative: false, enabledKeys: [], hidden: false },
  { name: "all models hidden", hasEnabledAlternative: false, enabledKeys: [], hidden: true },
])("preserves the draft or applies an enabled alternative: $name", async ({ hasEnabledAlternative, enabledKeys, hidden }) => {
  const disabled = { ...model, key: "gpt-image-2-text-to-image", task_modes: ["text_to_image"], input_patterns: ["prompt_only"], image_inputs: { required_min: 0, required_max: 0 } };
  const enabled = { ...disabled, key: "enabled-text-model" };
  const preset: MediaPreset = {
    preset_id: "travel", key: "travel", label: "Travel preset", status: "active", source_kind: "custom",
    model_key: disabled.key, applies_to_models: hasEnabledAlternative ? [disabled.key, enabled.key] : [disabled.key],
    applies_to_task_modes: ["text_to_image"], applies_to_input_patterns: ["prompt_only"],
    prompt_template: "Travel to {{destination}}", input_schema_json: [{ key: "destination", label: "Destination", default_value: "Venice" }], input_slots_json: [],
  };
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    if (path === "/api/control/media-presets/travel") return Response.json({ ok: true, preset });
    if (path.startsWith("/api/control/media-presets?")) return Response.json({ ok: true, presets: [preset], total: 1, next_offset: null });
    return Response.json({ ok: true });
  });
  renderStudio(null, [{ id: "saved-reference", kind: "images", file: null, assetId: original.asset_id, previewUrl: "/files/original.png" }], "Keep my draft", undefined, model, {
    models: [model, disabled, enabled].map(entry => ({ ...entry, studio_exposed: !hidden })), presets: [preset],
    queuePolicies: [model, disabled, enabled].map(entry => ({ model_key: entry.key, enabled: enabledKeys.includes(entry.key), max_outputs_per_run: 1 })),
  });
  await waitFor(() => expect(readStudioComposerDraft()?.attachments).toHaveLength(1));
  fireEvent.click(screen.getByRole("button", { name: "Library" }));
  fireEvent.click(screen.getByRole("button", { name: "Media Presets", exact: true }));
  const browser = await screen.findByTestId("studio-preset-browser");
  fireEvent.click(within(browser).getByRole("button", { name: "Use preset" }));
  if (hasEnabledAlternative) {
    await waitFor(() => expect(screen.queryByTestId("studio-preset-browser")).toBeNull());
    expect(screen.getByDisplayValue("Venice")).toBeTruthy();
    const draft = readStudioComposerDraft()!;
    expect(draft.modelKey).toBe(enabled.key);
    expect(draft.selectedPresetId).toBe(preset.preset_id);
  } else {
    expect(await within(browser).findByText(/This preset has no enabled compatible model/)).toBeTruthy();
    expect(within(browser).getByRole("button", { name: "Use preset" }).hasAttribute("disabled")).toBe(false);
    const draft = readStudioComposerDraft()!;
    expect(draft.modelKey).toBe(model.key);
    expect(draft.selectedPresetId).toBe("");
    expect(draft.prompt).toBe("Keep my draft");
    expect(draft.attachments).toHaveLength(1);
  }
});

it("toggles the desktop composer with C outside the prompt, chords, and dialogs", () => {
  mockDraftRequests();
  vi.stubGlobal("innerWidth", 1265);
  const { container } = renderStudio(null, []);
  const toggle = screen.getByRole("button", { name: "Collapse Studio composer" });
  const prompt = container.querySelector<HTMLTextAreaElement>("#studio-composer-shell textarea")!;

  fireEvent.keyDown(prompt, { key: "c" });
  fireEvent.keyDown(window, { key: "c", ctrlKey: true });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");

  fireEvent.keyDown(window, { key: "c" });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(window, { key: "c", repeat: true });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  fireEvent.keyDown(window, { key: "c" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");

  inspectGalleryImage(original);
  fireEvent.keyDown(window, { key: "c" });
  fireEvent.click(screen.getByRole("button", { name: "Close media details" }));
  expect(screen.getByRole("button", { name: "Collapse Studio composer" })).toBeTruthy();
});

it("closes the model picker when C collapses the composer", () => {
  mockDraftRequests();
  vi.stubGlobal("innerWidth", 1265);
  renderStudio(null, []);
  const picker = screen.getByTestId("studio-picker-model");
  fireEvent.click(picker);
  expect(picker.getAttribute("aria-expanded")).toBe("true");

  fireEvent.keyDown(picker, { key: "c" });
  expect(screen.queryByTestId("studio-picker-model")).toBeNull();

  fireEvent.keyDown(window, { key: "c" });
  const reopenedPicker = screen.getByTestId("studio-picker-model");
  expect(reopenedPicker.getAttribute("aria-expanded")).toBe("false");
});

it("only switches after confirmation and reopens each image's own saved draft", async () => {
  const fetchDraft = mockDraftRequests();
  renderStudio(original, [upload("support")], undefined, savedDraft.source);
  await screen.findByText("Selected area");

  const edit = clickEdit(replacement);
  fireEvent.keyDown(replacementDialog(), { key: "ArrowLeft" });
  expect(replacementDialog()).toBeTruthy();
  fireEvent.click(
    within(replacementDialog()).getByRole("button", { name: "Cancel" }),
  );
  expect(document.activeElement).toBe(edit);
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    original.asset_id,
  );
  expect(screen.queryByRole("dialog", { name: "Edit image" })).toBeNull();

  editFromInspector();
  confirmReplacement();
  const editor = within(await editorDialog());
  expect(editor.getByText("No saved draft")).toBeTruthy();
  expect(editor.getByText("Image 2").title).toBe("support.png");
  fireEvent.change(editor.getByRole("textbox"), {
    target: { value: "Unsaved instructions" },
  });
  fireEvent.click(editor.getByRole("button", { name: "Cancel" }));
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    original.asset_id,
  );
  expect(window.__mediaStudioComposerDraft?.prompt).toBe(
    "Use the color from image 2",
  );

  clickEdit(replacement);
  confirmReplacement();
  const secondEditor = within(await editorDialog());
  fireEvent.click(secondEditor.getByRole("button", { name: "Apply" }));
  await screen.findByText("Selected area");
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    replacement.asset_id,
  );
  clickEdit(replacement);
  const sameTarget = within(await editorDialog());
  expect(sameTarget.getByText("replacement saved draft")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(sameTarget.getByRole("button", { name: "Cancel" }));

  clickEdit(original);
  confirmReplacement();
  expect(
    within(await editorDialog()).getByText(savedDraft.revision),
  ).toBeTruthy();
  const writes = fetchDraft.mock.calls.flatMap(([path, init]) =>
    init?.method && init.method !== "GET" ? [[path, init.method]] : [],
  );
  expect(writes).toEqual([
    ["/api/control/image-guidance/asset%3Areplacement", "POST"],
  ]);
});

it("replaces an uploaded image 1 in place and restores its usable preview on Cancel", async () => {
  mockDraftRequests();
  renderStudio(null, [upload("upload"), upload("support")]);
  const oldPreview = await screen.findByRole("button", {
    name: "Image reference 1",
  });
  const oldUrl = oldPreview.querySelector("img")?.getAttribute("src");
  clickEdit(replacement);
  confirmReplacement();
  const editor = within(await editorDialog());
  expect(editor.getByText("Image 2").title).toBe("support.png");
  expect(editor.queryByText("Image 3")).toBeNull();
  expect(
    window.__mediaStudioComposerDraft?.attachments.map(({ id }) => id),
  ).toEqual(["support"]);

  fireEvent.click(editor.getByRole("button", { name: "Cancel" }));
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBeNull();
  expect(
    window.__mediaStudioComposerDraft?.attachments.map(({ id }) => id),
  ).toEqual(["upload", "support"]);
  const newPreview = screen.getByRole("button", { name: "Image reference 1" });
  const newUrl = newPreview.querySelector("img")?.getAttribute("src");
  expect(URL.revokeObjectURL).toHaveBeenCalledWith(oldUrl);
  expect(newUrl).toMatch(/^blob:upload\.png/);
  expect(newUrl).not.toBe(oldUrl);
});

it("opens an empty composer without prompting and allows rollback when loading the draft fails", async () => {
  mockDraftRequests("asset:replacement");
  renderStudio(null, []);
  clickEdit(replacement);
  expect(await screen.findByText("Draft unavailable")).toBeTruthy();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBeNull();
  expect(screen.queryByText("Draft unavailable")).toBeNull();
});

it("leaves draft recovery accessible when Edit image starts from expanded references", async () => {
  mockDraftRequests(savedDraft.source);
  renderStudio(original, []);
  const expand = await screen.findByRole("button", {
    name: "Expand image references",
  });
  fireEvent.click(expand);
  const expanded = screen.getByRole("dialog", { name: "References" });
  fireEvent.click(within(expanded).getByRole("button", { name: "Edit image" }));
  expect(await screen.findByText("Draft unavailable")).toBeTruthy();
  expect(screen.queryByRole("dialog", { name: "References" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Cancel edit" }));
  expect(screen.queryByText("Draft unavailable")).toBeNull();
  expectOrdinaryReference();
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    original.asset_id,
  );
});

it("cancels or confirms Use image without deleting the original's saved guidance", async () => {
  const nativeConfirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  const fetchDraft = mockDraftRequests();
  renderStudio(original, [upload("support")], undefined, savedDraft.source);
  await screen.findByText("Selected area");
  inspectGalleryImage(replacement);

  const trigger = useImageFromInspector();
  const dialogName = "Use this image instead?";
  const dialog = screen.getByRole("alertdialog", { name: dialogName });
  expect(
    within(dialog).getByText(
      "Your current image’s mask or annotations will stay saved. You can return to them later.",
    ),
  ).toBeTruthy();
  expect(document.activeElement).toBe(dialog);
  fireEvent.keyDown(dialog, { key: "ArrowLeft" });
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    original.asset_id,
  );

  useImageFromInspector();
  fireEvent.click(
    within(screen.getByRole("alertdialog", { name: dialogName })).getByRole(
      "button",
      { name: "Use image" },
    ),
  );
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    replacement.asset_id,
  );
  expect(referenceImage(2).getAttribute("src")).toContain("support.png");
  expect(screen.queryByText("Selected area")).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Image details" })).toBeNull();
  expect(screen.queryByRole("dialog", { name: "Edit image" })).toBeNull();

  inspectGalleryImage(original);
  useImageFromInspector();
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByRole("button", { name: /for image 1$/ })).toBeNull();
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    original.asset_id,
  );
  expect(nativeConfirm).not.toHaveBeenCalled();
  expect(
    fetchDraft.mock.calls.filter(
      ([, init]) => init?.method && init.method !== "GET",
    ),
  ).toEqual([]);
});

it("warns about renumbering and preserves the existing uploaded reference on Use image", async () => {
  const nativeConfirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  mockDraftRequests();
  renderStudio(null, [upload("upload")]);
  await screen.findByRole("button", { name: "Image reference 1" });
  inspectGalleryImage(replacement);

  const trigger = useImageFromInspector();
  const dialogName = "Use this image as image 1?";
  const dialog = within(screen.getByRole("alertdialog", { name: dialogName }));
  expect(
    dialog.getByText(
      "Your image numbers will change. Update any image numbers in your prompt if needed.",
    ),
  ).toBeTruthy();
  fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(trigger);
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBeNull();
  expect(
    window.__mediaStudioComposerDraft?.attachments.map(({ id }) => id),
  ).toEqual(["upload"]);

  useImageFromInspector();
  fireEvent.click(
    within(screen.getByRole("alertdialog", { name: dialogName })).getByRole(
      "button",
      { name: "Use image" },
    ),
  );
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBe(
    replacement.asset_id,
  );
  expect(referenceImage(2).getAttribute("src")).toContain("upload.png");
  expect(window.__mediaStudioComposerDraft?.prompt).toBe(
    "Use the color from image 2",
  );
  expect(nativeConfirm).not.toHaveBeenCalled();
});

function requestImageRemoval(number: number) {
  const remove = screen.getByRole("button", {
    name: `Remove Image reference ${number}`,
  });
  remove.focus();
  fireEvent.click(remove);
  return remove;
}

function referenceImage(
  index: number,
  scope: Pick<typeof screen, "getByRole"> = screen,
) {
  return scope.getByRole("img", { name: `Image reference ${index}` });
}

it("asks before renumbering images referenced by a prompt and preserves the prompt", async () => {
  const nativeConfirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  mockDraftRequests();
  renderStudio(replacement, [upload("support"), upload("remaining")]);
  await screen.findByRole("button", { name: "Image reference 3" });

  const remove = requestImageRemoval(2);
  const dialogName = "Remove image 2?";
  const dialog = screen.getByRole("alertdialog", { name: dialogName });
  expect(document.activeElement).toBe(dialog);
  expect(
    within(dialog).getByText(
      "Later images will get new numbers. Update any image numbers in your prompt if needed.",
    ),
  ).toBeTruthy();
  fireEvent.keyDown(dialog, { key: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(document.activeElement).toBe(remove);

  requestImageRemoval(2);
  fireEvent.click(
    within(screen.getByRole("alertdialog", { name: dialogName })).getByRole(
      "button",
      { name: "Cancel" },
    ),
  );
  expect(document.activeElement).toBe(remove);
  expect(referenceImage(2).getAttribute("src")).toContain("support.png");
  expect(referenceImage(3).getAttribute("src")).toContain("remaining.png");

  requestImageRemoval(2);
  fireEvent.click(
    within(screen.getByRole("alertdialog", { name: dialogName })).getByRole(
      "button",
      { name: "Remove image" },
    ),
  );
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(remove.isConnected).toBe(false);
  expect(document.activeElement?.id).toBe("studio-composer-shell");
  expect(referenceImage(2).getAttribute("src")).toContain("remaining.png");
  expect(screen.queryByTestId("studio-multi-image-slot-3")).toBeNull();
  expect(window.__mediaStudioComposerDraft?.prompt).toBe(
    "Use the color from image 2",
  );

  requestImageRemoval(2);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(screen.queryByTestId("studio-multi-image-slot-2")).toBeNull();
  expect(nativeConfirm).not.toHaveBeenCalled();
});

it("warns when removing image 1 with saved guidance and restores its draft when restaged", async () => {
  const fetchDraft = mockDraftRequests();
  renderStudio(original, [upload("support")], "", savedDraft.source);
  await screen.findByText("Selected area");

  requestImageRemoval(1);
  const dialog = screen.getByRole("alertdialog", { name: "Remove image 1?" });
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove image" }));
  expect(window.__mediaStudioComposerDraft?.sourceAssetId).toBeNull();
  expect(referenceImage(1).getAttribute("src")).toContain("support.png");
  expect(document.activeElement?.id).toBe("studio-composer-shell");
  expect(screen.queryByText("Selected area")).toBeNull();

  inspectGalleryImage(original);
  useImageFromInspector();
  expect(screen.queryByRole("button", { name: /for image 1$/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit image" }));
  const editor = within(await editorDialog());
  expect(editor.getByText(savedDraft.revision)).toBeTruthy();
  expect(editor.getByText("Image 2").title).toBe("support.png");
  expect(
    fetchDraft.mock.calls.filter(
      ([, init]) => init?.method && init.method !== "GET",
    ),
  ).toEqual([]);
});

it("removes a reference immediately when there are no prompt instructions or saved guidance", async () => {
  mockDraftRequests();
  renderStudio(replacement, [upload("support"), upload("remaining")], "");
  await screen.findByRole("button", { name: "Image reference 3" });

  requestImageRemoval(2);
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(referenceImage(2).getAttribute("src")).toContain("remaining.png");
});

function expectOrdinaryReference() {
  expect(
    screen.getByRole("region", { name: "Staged references" }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: /for image 1$/ })).toBeNull();
}

it("keeps a dropped gallery image with an existing draft ordinary in the UI and request", async () => {
  const fetchDraft = mockDraftRequests();
  renderStudio(null, []);
  fireEvent.drop(
    await screen.findByRole("button", { name: "Add image references" }),
    {
      dataTransfer: { getData: () => original.asset_id, files: [] },
    },
  );
  await screen.findByRole("button", { name: "Image reference 1" });
  expectOrdinaryReference();

  await waitFor(() => {
    const body = fetchDraft.mock.calls.find(
      ([url]) => url === "/api/control/media",
    )?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get("source_asset_id")).toBe(original.asset_id);
    expect((body as FormData).get("image_guidance")).toBeNull();
  });
  expect(
    fetchDraft.mock.calls.some(([url]) =>
      String(url).includes("/image-guidance/"),
    ),
  ).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Edit image" }));
  const editor = within(await editorDialog());
  expect(editor.getByText(savedDraft.revision)).toBeTruthy();
  expect(editor.getByRole("region", { name: "Image to edit" })).toBeTruthy();
  fireEvent.click(editor.getByRole("button", { name: "Cancel" }));
  expectOrdinaryReference();
});

function dropGalleryImage(asset: MediaAsset, target: HTMLElement) {
  const tile = screen
    .getByRole("button", {
      name: `Inspect image: ${asset.prompt_summary}`,
    })
    .closest('[draggable="true"]');
  if (!tile) throw new Error("Expected a draggable gallery tile");
  const data = new Map<string, string>();
  const dataTransfer = {
    files: [],
    effectAllowed: "none",
    dropEffect: "none",
    getData: (type: string) => data.get(type) ?? "",
    setData: (type: string, value: string) => data.set(type, value),
    setDragImage: vi.fn(),
  };
  fireEvent.dragStart(tile, { dataTransfer });
  fireEvent.dragOver(target, { dataTransfer });
  if (target.hasAttribute("data-drag-active")) {
    expect(target.dataset.dragActive).toBe("true");
    fireEvent.dragLeave(target, { dataTransfer });
    expect(target.dataset.dragActive).toBe("false");
    fireEvent.dragOver(target, { dataTransfer });
  }
  fireEvent.drop(target, { dataTransfer });
  return dataTransfer;
}

function referenceDropTarget(scope: Pick<typeof screen, "getByRole"> = screen) {
  const target = scope
    .getByRole("button", { name: "Add image references" })
    .closest<HTMLElement>("[data-drag-active]");
  if (!target) throw new Error("Expected an add reference drop target");
  return target;
}

async function addLibraryImage() {
  fireEvent.click(screen.getByRole("button", { name: "Add image references" }));
  fireEvent.click(screen.getByText("Choose from library"));
  const library = within(await screen.findByTestId("studio-reference-library"));
  expect(library.getByRole("button", { name: "Videos", exact: true })).toBeTruthy();
  expect(library.getByRole("button", { name: "Audio", exact: true })).toBeTruthy();
  const tile = await screen.findByTestId(
    "studio-reference-library-item-library-image",
  );
  fireEvent.click(within(tile).getByRole("button", { name: /Select / }));
  fireEvent.click(screen.getByRole("button", { name: "Add 1 reference" }));
}

it.each(["gallery", "library"] as const)(
  "appends a dropped gallery image after a %s reference",
  async (first) => {
    const request = mockDraftRequests();
    renderStudio(null, []);
    if (first === "gallery") {
      dropGalleryImage(
        original,
        screen.getByRole("button", { name: "Add image references" }),
      );
    } else {
      await addLibraryImage();
    }
    await screen.findByRole("button", { name: "Image reference 1" });
    expect(screen.getByText("1/3")).toBeTruthy();
    const target = referenceDropTarget();
    const drag = dropGalleryImage(replacement, target);
    expect(drag.effectAllowed).toBe("copy");
    expect(drag.dropEffect).toBe("copy");
    expect(target.dataset.dragActive).toBe("false");
    await screen.findByRole("button", { name: "Image reference 2" });
    expect(screen.getByText("2/3")).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      "/api/control/files/replacement.png?inline=1",
      {
        credentials: "same-origin",
      },
    );
    expectOrdinaryReference();
    expect(referenceImage(1).getAttribute("src")).toContain(
      first === "gallery" ? "original.png" : "library.png",
    );
    expect(referenceImage(2).getAttribute("src")).toContain("replacement.png");

    const third = upload("third-upload");
    fireEvent.drop(referenceDropTarget(), {
      dataTransfer: { getData: () => "", files: [third.file] },
    });
    await screen.findByRole("button", { name: "Image reference 3" });
    expect(referenceImage(3).getAttribute("src")).toContain("third-upload.png");
    expect(screen.getByText("3/3")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Add image references" }),
    ).toBeNull();
    expectOrdinaryReference();
  },
);

it("restores a composer without an explicit edit role as ordinary references", async () => {
  const fetchDraft = mockDraftRequests();
  renderStudio(original, [upload("support")]);
  await screen.findByRole("button", { name: "Image reference 2" });
  expectOrdinaryReference();
  expect(
    fetchDraft.mock.calls.some(([url]) =>
      String(url).includes("/image-guidance/"),
    ),
  ).toBe(false);
});

it("keeps append visible and opens all staged images from overflow in a narrow composer", async () => {
  mockDraftRequests();
  vi.stubGlobal("innerWidth", 390);
  renderStudio(
    original,
    Array.from({ length: 14 }, (_, index) => upload(`reference-${index + 2}`)),
    "",
    undefined,
    { ...model, image_inputs: { required_min: 1, required_max: 16 } },
  );
  expect(screen.getByText("15/16")).toBeTruthy();
  expect(referenceDropTarget()).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Image reference 15" }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole("button", { name: /Show \d+ more image references/ }),
  );
  const expanded = within(screen.getByRole("dialog", { name: "References" }));
  expect(
    screen.getByRole("button", { name: "Show 14 more image references" }),
  ).toBeTruthy();
  expect(expanded.getAllByTestId(/^studio-multi-image-slot-\d+$/)).toHaveLength(
    15,
  );
  const last = await expanded.findByRole("img", { name: "Image reference 15" });
  expect(last.getAttribute("src")).toContain("reference-15.png");
  expect(referenceDropTarget(expanded)).toBeTruthy();
});

it("keeps shared preview, direct trash, corner replacement and edit controls after uploads", async () => {
  mockDraftRequests();
  renderStudio(null, []);
  fireEvent.change(screen.getByTestId("studio-multi-image-input"), {
    target: {
      files: [upload("first-upload").file, upload("second-upload").file],
    },
  });
  await screen.findByRole("button", { name: "Image reference 2" });
  expectOrdinaryReference();
  expect(referenceImage(1).getAttribute("src")).toContain("first-upload.png");
  expect(referenceImage(2).getAttribute("src")).toContain("second-upload.png");

  const expand = screen.getByRole("button", {
    name: "Expand image references",
  });
  fireEvent.click(expand);
  const expanded = within(screen.getByRole("dialog", { name: "References" }));
  expect(expanded.getByRole("status").textContent).toContain("2 of 3 images");
  expect(referenceImage(2, expanded).getAttribute("src")).toContain(
    "second-upload.png",
  );
  expect(expanded.getByRole("button", { name: "Edit image" })).toBeTruthy();
  const tile = within(expanded.getByTestId("studio-multi-image-slot-1"));
  const preview = tile.getByRole("button", { name: "Image reference 1" });
  expect(preview.classList.contains("surface-preview-frame")).toBe(true);
  expect(
    tile
      .getByRole("button", { name: "Remove Image reference 1" })
      .querySelector(".lucide-trash-2"),
  ).toBeTruthy();
  const replace = tile.getByRole("button", {
    name: "Replace image reference 1",
  });
  expect(replace.closest(".studio-staged-media-replace")).toBeTruthy();
  expect(replace.querySelector(".lucide-chevron-down")).toBeTruthy();
  expect(tile.getByRole("button", { name: "Edit image" })).toBeTruthy();

  const replacementInput = tile.getByTestId(
    "studio-multi-image-slot-1-replace",
  );
  const openFilePicker = vi
    .spyOn(replacementInput, "click")
    .mockImplementation(() => {});
  fireEvent.click(replace);
  const uploadOption = screen.getByText("Upload file");
  expect(uploadOption.closest("[popover]")?.getAttribute("popover")).toBe(
    "manual",
  );
  fireEvent.click(uploadOption);
  expect(openFilePicker).toHaveBeenCalledOnce();
  expect(document.activeElement).toBe(replace);

  fireEvent.click(replace);
  expect(expanded.getByText("Choose from library")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(document.activeElement).toBe(replace);
  expect(replace.getAttribute("aria-expanded")).toBe("false");
  expect(screen.getByRole("dialog", { name: "References" })).toBeTruthy();
  fireEvent.click(expanded.getByRole("button", { name: "Done" }));
  expect(document.activeElement).toBe(expand);
  expect(screen.getByText("2/3")).toBeTruthy();
});

it.each(["composer", "expanded"] as const)(
  "keeps focus on image 1 after clearing its guidance in the %s view",
  async (view) => {
    const fetchDraft = mockDraftRequests();
    renderStudio(original, [upload("support")], "", savedDraft.source);
    await screen.findByText("Selected area");
    if (view === "expanded") {
      fireEvent.click(
        screen.getByRole("button", { name: "Expand image references" }),
      );
    }
    const tile = within(screen.getByTestId("studio-multi-image-slot-1"));
    const menu = tile.getByRole("button", {
      name: "Selected area for image 1",
    });
    menu.focus();
    fireEvent.click(menu);
    fireEvent.click(tile.getByText("Clear selection"));

    const edit = await tile.findByRole("button", { name: "Edit image" });
    expect(document.activeElement).toBe(edit);
    expect(
      tile.queryByRole("button", { name: "Selected area for image 1" }),
    ).toBeNull();
    expect(referenceImage(1, tile).getAttribute("src")).toContain(
      "original.png",
    );
    expect(
      window.__mediaStudioComposerDraft?.attachments.map(({ id }) => id),
    ).toEqual(["support"]);
    expect(fetchDraft).toHaveBeenCalledWith(
      `/api/control/image-guidance/asset%3Aoriginal?revision=${encodeURIComponent(savedDraft.revision)}`,
      { method: "DELETE" },
    );
  },
);

it("adds a library image without reviving its draft until Edit image and Apply", async () => {
  const fetchDraft = mockDraftRequests();
  const mounted = renderStudio(null, []);
  await addLibraryImage();
  await screen.findByRole("button", { name: "Image reference 1" });
  expectOrdinaryReference();
  expect(
    fetchDraft.mock.calls.some(([url]) =>
      String(url).includes("/image-guidance/"),
    ),
  ).toBe(false);

  fireEvent.click(screen.getByRole("button", { name: "Edit image" }));
  const editor = within(await editorDialog());
  expect(editor.getByText(libraryDraft.revision)).toBeTruthy();
  fireEvent.click(editor.getByRole("button", { name: "Apply" }));
  await screen.findByText("Selected area");
  const target = screen.getByTestId("studio-multi-image-slot-1");
  const guidance = within(target).getByRole("button", {
    name: "Selected area for image 1",
  });
  expect(guidance.textContent).toContain("Selected area");
  expect(screen.getByText("1/3")).toBeTruthy();
  dropGalleryImage(replacement, referenceDropTarget());
  await screen.findByRole("button", { name: "Image reference 2" });
  expect(referenceImage(2).getAttribute("src")).toContain("replacement.png");
  expect(screen.getByText("2/3")).toBeTruthy();
  expect(within(target).getByText("Selected area")).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Expand image references" }),
  );
  const expanded = within(screen.getByRole("dialog", { name: "References" }));
  expect(
    expanded.getByRole("button", { name: "Selected area for image 1" }),
  ).toBeTruthy();
  expect(referenceImage(2, expanded).getAttribute("src")).toContain(
    "replacement.png",
  );
  fireEvent.drop(referenceDropTarget(expanded), {
    dataTransfer: { getData: () => "", files: [upload("third-upload").file] },
  });
  await expanded.findByRole("button", { name: "Image reference 3" });
  expect(referenceImage(3, expanded).getAttribute("src")).toContain(
    "third-upload.png",
  );
  expect(expanded.getByRole("status").textContent).toContain(
    "Reference limit reached",
  );
  fireEvent.click(expanded.getByRole("button", { name: "Done" }));
  expect(screen.getByText("3/3")).toBeTruthy();
  const composer = window.__mediaStudioComposerDraft;
  expect(composer?.imageGuidanceTargetId).toBe(
    `attachment:${composer?.attachments[0]?.id}`,
  );

  mounted.unmount();
  delete window.__mediaStudioComposerDraft;
  mountStudio();
  await screen.findByText("Selected area");
  expect(
    screen.getByRole("button", { name: "Selected area for image 1" }),
  ).toBeTruthy();

  fireEvent.click(
    screen.getByRole("button", { name: "Selected area for image 1" }),
  );
  expect(screen.getByText("Download mask PNG")).toBeTruthy();
  expect(screen.getByText("Clear selection")).toBeTruthy();
  fireEvent.keyDown(window, { key: "Escape" });
  fireEvent.click(
    screen.getByRole("button", { name: "Replace image reference 1" }),
  );
  fireEvent.click(screen.getByText("Choose from library"));
  const libraryReplacement = await screen.findByTestId(
    "studio-reference-library-item-library-image",
  );
  expect(within(screen.getByTestId("studio-reference-library")).getByRole("button", { name: "Videos", exact: true })).toBeTruthy();
  fireEvent.click(
    within(libraryReplacement).getByRole("button", { name: /Select / }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Add 1 reference" }));
  expectOrdinaryReference();
});

it.each(["commits", "fails"] as const)(
  "shows a reference write in the dialog until it %s",
  async (outcome) => {
    mockDraftRequests();
    renderStudio(original, [upload("support")]);
    const write = Promise.withResolvers<void>();
    vi.mocked(updateDraftFiles).mockReturnValueOnce(write.promise);
    fireEvent.drop(referenceDropTarget(), {
      dataTransfer: { getData: () => "", files: [upload("pending-file").file] },
    });

    const savingText = "Saving temporary references. Wait before reloading.";
    await screen.findByText(savingText);
    fireEvent.click(screen.getByRole("button", { name: "Expand image references" }));
    const dialog = within(screen.getByRole("dialog", { name: "References" }));
    expect(dialog.getByText(savingText)).toBeTruthy();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(false);

    await act(async () => {
      if (outcome === "commits") write.resolve();
      else write.reject(new Error("Storage unavailable"));
    });

    expect(dialog.queryByText(savingText)).toBeNull();
    expect(window.dispatchEvent(new Event("beforeunload", { cancelable: true }))).toBe(true);
    const error = dialog.queryByText(/Temporary references could not be saved/);
    expect(Boolean(error)).toBe(outcome === "fails");
  },
);
