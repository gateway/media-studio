import type { StudioLayerComposerAction } from "./use-studio-layer-composer";
import dynamic from "next/dynamic";
import { useState } from "react";
import type { StudioReferencePreview } from "@/lib/media-studio-helpers";
import { studioLayerResult } from "@/lib/studio-layer-results";
import { mediaVariantUrl } from "@/lib/studio-media-urls";
import type { MediaAsset } from "@/lib/types";

const StudioLayerEditor = dynamic(
  () => import("@/components/studio/studio-layer-editor"),
  { ssr: false },
);

function originalSourceUrl(
  asset: MediaAsset,
  previews: StudioReferencePreview[],
) {
  const source = previews.find(
    (reference) => reference.kind === "images" && !reference.guidance,
  );
  return (
    mediaVariantUrl(asset.source_asset, "original") ??
    source?.fullUrl ??
    source?.url ??
    null
  );
}

/** The inspector suspends its focus trap while the stack portal owns the keyboard. */
export function useStudioLayerEditor(
  asset: MediaAsset,
  previews: StudioReferencePreview[],
  composerAction?: {
    replacesTarget: boolean;
    onOpen: () => void;
  },
  layerComposer?: StudioLayerComposerAction,
) {
  const group = studioLayerResult(asset);
  const [editorAsset, setEditorAsset] = useState<MediaAsset["asset_id"] | null>(
    null,
  );
  const open = group?.complete
    ? () => setEditorAsset(asset.asset_id)
    : undefined;
  const showing = Boolean(group?.complete && editorAsset === asset.asset_id);
  const dialog =
    showing && group ? (
      <StudioLayerEditor
        key={asset.asset_id}
        group={group}
        sourceUrl={originalSourceUrl(asset, previews)}
        composer={layerComposer}
        onClose={() => setEditorAsset(null)}
      />
    ) : null;
  return { open, dialog, composerAction: group ? undefined : composerAction };
}
