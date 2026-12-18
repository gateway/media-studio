import { studioLayerResult } from "@/lib/studio-layer-results";
import type { MediaAsset } from "@/lib/types";

function layerLabel(asset: MediaAsset) {
  if (asset.display_label?.trim()) return asset.display_label;
  const group = studioLayerResult(asset);
  return group?.slots.find((slot) => slot.assetId === String(asset.asset_id))?.label;
}

export function studioAssetLabel(asset: MediaAsset | null | undefined, fallback = "Media") {
  if (!asset) return fallback;
  const label = layerLabel(asset);
  if (label) return label;
  if (asset.prompt_summary?.trim()) return asset.prompt_summary;
  return promptlessAssetLabel(asset, fallback);
}

function promptlessAssetLabel(asset: MediaAsset, fallback: string) {
  const tools: Record<string, string> = {
    "nano-banana-3-segment": "Transparent cutout",
    "nano-banana-3-layer-decomposition": "Separated image layer", "nano-banana-3-upscale": "Upscaled image",
  };
  const kinds: Record<string, string> = { image: "Generated image", video: "Generated video", audio: "Generated audio" };
  return tools[String(asset.model_key)] ?? (fallback !== "Media" ? fallback : kinds[String(asset.generation_kind)] ?? fallback);
}
