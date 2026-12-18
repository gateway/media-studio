import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset, MediaModelSummary } from "@/lib/types";
import { modelInputLimit } from "@/lib/studio-model-support";
import { motionVideoDurationFromAsset } from "@/lib/studio-motion-validation";

const youtubeHosts = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"]);
const youtubeVideoId = /^[A-Za-z0-9_-]{11}$/;

function youtubeId(url: URL) {
  const parts = url.pathname.replace(/^\/|\/$/g, "").split("/");
  if (url.hostname === "youtu.be" && parts.length === 1) return parts[0];
  if (parts.length === 1 && parts[0] === "watch") {
    const values = url.searchParams.getAll("v");
    return values.length === 1 ? values[0] : "";
  }
  if (parts.length === 2 && ["shorts", "embed", "live"].includes(parts[0])) return parts[1];
  return "";
}

export function requireYouTubeUrl(value: string) {
  const text = value.trim();
  let url: URL;
  try { url = new URL(text); } catch { throw new Error("Use a public YouTube video link."); }
  const publicUrl = ["http:", "https:"].includes(url.protocol) && !url.username && !url.password;
  if (!publicUrl || !youtubeHosts.has(url.hostname) || !youtubeVideoId.test(youtubeId(url)))
    throw new Error("Use a public YouTube video link.");
  return text;
}

function referenceLimits(model: MediaModelSummary) {
  const constraints = model.input_constraints ?? {};
  return {
    images: model.image_inputs ? modelInputLimit(model, "image_inputs") : 14,
    videos: model.video_inputs ? modelInputLimit(model, "video_inputs") : 1,
    imageMaxMb: Number(constraints.image_max_mb ?? 50),
    videoMaxMb: Number(constraints.video_max_mb ?? 100),
    durationMax: Number(constraints.video_duration_max_seconds ?? 600),
    imageFormats: declaredFormats(constraints.image_formats, ["jpeg", "png", "webp"]),
    videoFormats: declaredFormats(constraints.video_formats, ["mp4", "mov", "webm"]),
  };
}

function declaredFormats(value: unknown, fallback: string[]) {
  return Array.isArray(value) ? value.map(String) : fallback;
}

type ReferenceLimits = ReturnType<typeof referenceLimits>;

function referenceCountError(attachments: AttachmentRecord[], source: MediaAsset | null, limits: ReferenceLimits) {
  const images = attachments.filter(({ kind }) => kind === "images").length + Number(source?.generation_kind === "image");
  const videos = attachments.filter(({ kind }) => kind === "videos").length + Number(source?.generation_kind === "video");
  if (images > limits.images) return `Use up to ${limits.images} image references.`;
  if (videos > limits.videos) return "Use a YouTube link or one video reference.";
  if (attachments.some(({ kind }) => kind === "audios")) return "Use images or a video to guide this still image.";
  return null;
}

function backgroundError(options: Record<string, unknown>) {
  if (options.background === "transparent" && ["jpg", "jpeg"].includes(String(options.output_format)))
    return "Transparent output requires Auto, PNG or WebP.";
  return null;
}

function attachmentMime(attachment: AttachmentRecord) {
  return attachment.file?.type || attachment.referenceRecord?.mime_type;
}

function imageReferenceError(image: AttachmentRecord, limits: ReferenceLimits, background: unknown) {
  const explicitBackground = background != null && background !== "auto";
  const allowed = limits.imageFormats.filter((format) => !explicitBackground || format !== "webp").map((format) => `image/${format}`);
  const mime = attachmentMime(image);
  if (mime && !allowed.includes(mime))
    return explicitBackground ? "Use JPEG or PNG references with this background." : "Use JPEG, PNG or WebP image references.";
  if (image.file && image.file.size > limits.imageMaxMb * 1024 ** 2) return `Each image reference must be ${limits.imageMaxMb} MB or smaller.`;
  return null;
}

function imageReferencesError(attachments: AttachmentRecord[], limits: ReferenceLimits, options: Record<string, unknown>) {
  for (const image of attachments.filter(({ kind }) => kind === "images")) {
    const error = imageReferenceError(image, limits, options.background);
    if (error) return error;
  }
  return null;
}

function videoFileError(video: AttachmentRecord, limits: ReferenceLimits) {
  const mime = attachmentMime(video);
  const allowed = limits.videoFormats.map((format) => format === "mov" ? "video/quicktime" : `video/${format}`);
  if (mime && !allowed.includes(mime)) return "Use an MP4, MOV or WebM video.";
  if (video.file && video.file.size > limits.videoMaxMb * 1024 ** 2) return `The video reference must be ${limits.videoMaxMb} MB or smaller.`;
  return null;
}

function videoDurationError(duration: number | null | undefined, maximum: number) {
  return duration == null || !Number.isFinite(duration) || duration <= 0 || duration > maximum
    ? "Choose a video with a verified duration of up to ten minutes." : null;
}

function videoReferenceError(video: AttachmentRecord, limits: ReferenceLimits) {
  if (video.remoteUrl) {
    try { requireYouTubeUrl(video.remoteUrl); return null; } catch { return "Use a public YouTube video link."; }
  }
  const duration = video.durationSeconds ?? video.referenceRecord?.duration_seconds;
  return videoFileError(video, limits) ?? videoDurationError(duration, limits.durationMax);
}

function videoReferencesError(attachments: AttachmentRecord[], limits: ReferenceLimits) {
  for (const video of attachments.filter(({ kind }) => kind === "videos")) {
    const error = videoReferenceError(video, limits);
    if (error) return error;
  }
  return null;
}

function sourceVideoError(source: MediaAsset | null, limits: ReferenceLimits) {
  return source?.generation_kind === "video" ? videoDurationError(motionVideoDurationFromAsset(source), limits.durationMax) : null;
}

export function stillReferenceInputError({ model, attachments, sourceAsset, options }: {
  model: MediaModelSummary | null; attachments: AttachmentRecord[];
  sourceAsset: MediaAsset | null; options: Record<string, unknown>;
}) {
  if (model?.key !== "nano-banana-3") return null;
  const limits = referenceLimits(model);
  return referenceCountError(attachments, sourceAsset, limits) ?? backgroundError(options) ??
    imageReferencesError(attachments, limits, options) ?? videoReferencesError(attachments, limits) ?? sourceVideoError(sourceAsset, limits);
}
