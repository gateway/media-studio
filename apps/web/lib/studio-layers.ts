import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";

export const LAYERS_MODEL = "nano-banana-3-layer-decomposition";
export function isLayerDecomposition(modelKey: string | null | undefined) {
  return modelKey === LAYERS_MODEL;
}

export function isSingleJobImageTool(modelKey: string) {
  return [LAYERS_MODEL, "nano-banana-3-upscale", "nano-banana-3-segment"].includes(modelKey);
}
export function singleJobOutputCount(modelKey: string, requested: number) {
  return isSingleJobImageTool(modelKey) ? 1 : requested;
}

export function layerImageCount(options: Record<string, unknown>) {
  if (Array.isArray(options.layer_prompts) && options.layer_prompts.length) return options.layer_prompts.length;
  const count = Number(options.num_layers);
  return [3, 4, 5, 6].includes(count) ? count : 6;
}

export function layerEstimateText(options: Record<string, unknown>) {
  if (layerCountError(options)) return null;
  const count = layerImageCount(options);
  if (!Array.isArray(options.layer_prompts) && String(options.num_layers ?? "auto") === "auto")
    return `Up to ${count} layers, including the background. You pay for the layers returned.`;
  return `${count} layers, including the background.`;
}

export function layerCountError(options: Record<string, unknown>) {
  if (!Array.isArray(options.layer_prompts)) return null;
  const count = String(options.num_layers ?? "auto");
  return count !== "auto" && options.layer_prompts.length !== Number(count)
    ? "Match Layers to the number of descriptions, or choose Auto." : null;
}

function layerFileMetadata(attachment: AttachmentRecord | undefined) {
  if (!attachment) return null;
  if (attachment.file) return { mime: attachment.file.type, size: attachment.file.size };
  if (attachment.referenceRecord) return { mime: attachment.referenceRecord.mime_type, size: attachment.referenceRecord.file_size_bytes };
  return null;
}

function layerFileError(metadata: ReturnType<typeof layerFileMetadata>) {
  if (!metadata) return null;
  if (metadata.mime && !["image/png", "image/jpeg"].includes(metadata.mime)) return "Choose a JPEG or PNG image.";
  if (metadata.size > 50 * 1024 ** 2) return "Choose an image of 50 MB or smaller.";
  return null;
}

function layerSourceError(source: MediaAsset | null) {
  const path = source?.hero_original_path ?? source?.hero_original_url;
  if (path && !/\.(?:png|jpe?g)(?:[?#]|$)/i.test(path)) return "Choose a JPEG or PNG image.";
  return null;
}

export function singleImageInputError(attachments: AttachmentRecord[], source: MediaAsset | null, action = "separate into layers") {
  if (attachments.length + Number(Boolean(source)) !== 1) return `Choose exactly one image to ${action}.`;
  if (attachments.some((item) => item.kind !== "images")) return "Choose one JPEG or PNG image.";
  if (source && source.generation_kind !== "image") return "Choose one JPEG or PNG image.";
  return layerFileError(layerFileMetadata(attachments[0])) ?? layerSourceError(source);
}

function layerPromptError(model: MediaModelSummary, prompt: string) {
  const limit = Number(model.prompt?.max_chars ?? 2000);
  return prompt.length > limit ? `Keep the optional prompt to ${limit} characters or fewer.` : null;
}

export function layerInputError(model: MediaModelSummary | null, prompt: string, _options: Record<string, unknown>, attachments: AttachmentRecord[], source: MediaAsset | null, priorError: string | null = null) {
  if (priorError) return priorError;
  if (!model || !isLayerDecomposition(model.key)) return null;
  return layerPromptError(model, prompt) ?? singleImageInputError(attachments, source);
}
