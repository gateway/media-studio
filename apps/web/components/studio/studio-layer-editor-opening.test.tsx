// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { StudioAssetInspector } from "./studio-asset-inspector";
import { layerGroup } from "@/lib/studio-layer-test-fixtures";
import { buildStudioReferencePreviews } from "@/lib/media-studio-helpers";
import type { MediaAsset } from "@/lib/types";
import type { StudioLayerResult } from "@/lib/studio-layer-results";

const editorProps = vi.hoisted(() => vi.fn());
vi.mock("next/dynamic", () => ({
  default: () =>
    function LayerEditor(props: {
      group: StudioLayerResult;
      sourceUrl: string | null;
      onClose: () => void;
    }) {
      editorProps(props);
      return (
        <div role="dialog" aria-label="Edit image">
          <button onClick={props.onClose}>Done</button>
        </div>
      );
    },
}));
afterEach(() => {
  cleanup();
  editorProps.mockClear();
});
function openInspector() {
  const group = layerGroup();
  const original: MediaAsset = {
    asset_id: "source",
    generation_kind: "image",
    created_at: "2026-12-13",
    hero_original_path: "outputs/original.png",
    hero_web_path: "outputs/smaller.webp",
  };
  const asset: MediaAsset = {
    asset_id: "id-1",
    job_id: group.id,
    source_asset_id: original.asset_id,
    generation_kind: "image",
    model_key: "nano-banana-3-layer-decomposition",
    created_at: "2026-12-13",
    payload: {
      graph: {
        output_metadata: {
          result_group: {
            group_id: group.id,
            complete: true,
            expected_count: 3,
            slots: group.slots.map((slot) => ({
              ...slot,
              asset_id: slot.assetId,
              original_path: slot.originalPath,
            })),
          },
        },
      },
    },
  };
  const previews = buildStudioReferencePreviews({
    asset,
    localAssets: [original],
    favoriteAssets: [],
  });
  const singleImageEditor = vi.fn();
  render(
    <StudioAssetInspector
      selectedAsset={asset}
      selectedAssetDisplayVisual={null}
      selectedAssetPlaybackVisual={null}
      selectedAssetPrompt={null}
      selectedAssetStructuredPresetActive={false}
      selectedAssetPresetLabel={null}
      selectedAssetPresetLoadKey={null}
      selectedAssetPresetDescription={null}
      selectedAssetPresetSlots={[]}
      selectedAssetPresetSlotValues={{}}
      selectedAssetPresetFields={[]}
      selectedAssetPresetInputValues={{}}
      selectedAssetProjectLabel={null}
      selectedAssetReferencePreviews={previews}
      favoriteAssetIdBusy={null}
      copyPromptStatus="idle"
      mobileInspectorPromptOpen={false}
      downloadActionLabel="Download"
      showReviseAction={false}
      onClose={vi.fn()}
      onOpenLightbox={vi.fn()}
      onCopyPrompt={vi.fn()}
      onToggleFavorite={vi.fn()}
      onUsePreset={vi.fn()}
      onOpenProject={vi.fn()}
      onOpenReference={vi.fn()}
      onMobileInspectorPromptOpenChange={vi.fn()}
      onDownload={vi.fn()}
      onDismiss={vi.fn()}
      onAnimate={vi.fn()}
      onUseImage={vi.fn()}
      onRevise={vi.fn()}
      imageEditorAction={{ replacesTarget: true, onOpen: singleImageEditor }}
    />,
  );
  return { previews, singleImageEditor };
}

it.each(["Edit image", "Edit layers"])(
  "opens the entire saved group through %s, suspending the inspector and preserving original comparison",
  (action) => {
    const { previews, singleImageEditor } = openInspector();
    expect(previews[0].url).toContain("smaller.webp");
    expect(previews[0].fullUrl).toContain("original.png");
    fireEvent.click(screen.getByRole("button", { name: action, exact: true }));
    expect(screen.getByTestId("studio-inspector").hasAttribute("inert")).toBe(
      true,
    );
    expect(screen.getByRole("dialog", { name: "Edit image" })).toBeTruthy();
    expect(
      editorProps.mock.lastCall?.[0].group.slots.map(
        (slot: { ordinal: number }) => slot.ordinal,
      ),
    ).toEqual([0, 1, 2]);
    expect(editorProps.mock.lastCall?.[0].sourceUrl).toContain(
      "/api/control/files/outputs/original.png",
    );
    expect(singleImageEditor).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByTestId("studio-inspector").hasAttribute("inert")).toBe(
      false,
    );
    expect(screen.queryByRole("dialog", { name: "Edit image" })).toBeNull();
  },
);
