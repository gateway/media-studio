// Copyright (c) 2026 Gateway. Noncommercial use. See repository LICENSE and ADDITIONAL_TERMS.md.
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import type { MediaAsset } from "@/lib/types";
import { isRecord } from "@/lib/utils";
import { motionVideoDurationFromAsset } from "@/lib/studio-motion-validation";

export function isReferenceVideoPricingModel(key: string | null | undefined) {
  return ["seedance-2.6", "happywan", "happywan-prime"].includes(String(key));
}

function videoDuration(item: Pick<AttachmentRecord, "durationSeconds" | "referenceRecord">) {
  return Number(item.durationSeconds ?? item.referenceRecord?.duration_seconds);
}
function positive(value: number) { return Number.isFinite(value) && value > 0; }

export function referenceVideoPricingOptions(key: string, options: Record<string, unknown>,
  attachments: Array<Pick<AttachmentRecord, "kind" | "durationSeconds" | "referenceRecord">>, source: MediaAsset | null) {
  const durations = attachments.filter((item) => item.kind === "videos").map(videoDuration);
  if (source?.generation_kind === "video") durations.push(Number(motionVideoDurationFromAsset(source)));
  const seconds = durations.every(positive) ? Math.ceil(durations.reduce((sum, value) => sum + value, 0)) : key.startsWith("happywan") ? 45 : 30;
  return { ...options, has_video_input: durations.length > 0, pricing_input_seconds: seconds };
}

export function legacySeedancePricingOptions(options: Record<string, unknown>, hasVideo: boolean) {
  return { pricing_variant: `${String(options.resolution ?? "720p").toLowerCase()}_${hasVideo ? "with_video_input" : "no_video_input"}` };
}

function numeric(value: unknown): number | null {
  if (value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}
function object(value: unknown) { return isRecord(value) ? value : {}; }
function durationMultiplier(rule: Record<string, unknown>, duration: unknown) {
  const configured = numeric(object(object(rule.multipliers).duration)[String(duration)]);
  if (configured != null) return configured;
  const seconds = numeric(duration);
  return seconds != null && seconds > 0 ? Math.ceil(seconds) : null;
}
function rateTotal(base: unknown, variants: Record<string, unknown>, outputTier: string, inputTier: string, outputSeconds: number, inputSeconds: number) {
  const unit = numeric(base);
  const outputRate = numeric(variants[outputTier]);
  const inputRate = inputSeconds > 0 ? numeric(variants[inputTier]) : 0;
  if (unit == null || outputRate == null || inputRate == null) return null;
  return unit * (outputRate * outputSeconds + inputRate * inputSeconds);
}

export function estimateReferenceVideoPricing(rule: Record<string, unknown>, key: string, options: Record<string, unknown>, count: number) {
  const unknown = { estimatedCredits: null, estimatedCostUsd: null };
  const duration = durationMultiplier(rule, options.duration ?? -1);
  if (duration == null) return unknown;
  const { tier, outputTier } = referencePricingTiers(key, options);
  const inputSeconds = Number(options.pricing_input_seconds ?? 0);
  const variants = object(object(rule.multipliers).pricing_variant);
  const outputs = Math.max(1, count || 1);
  return {
    estimatedCredits: scaledTotal(rateTotal(rule.base_credits, variants, outputTier, `${tier}_input`, duration, inputSeconds), outputs),
    estimatedCostUsd: scaledTotal(rateTotal(rule.base_cost_usd, variants, outputTier, `${tier}_input`, duration, inputSeconds), outputs),
  };
}

function scaledTotal(value: number | null, outputs: number) { return value == null ? null : value * outputs; }
function referencePricingTiers(key: string, options: Record<string, unknown>) {
  const resolution = String(options.resolution ?? "720p").toLowerCase();
  const tier = options.dynamic_range === "hdr" ? `${resolution}_hdr` : resolution;
  return { tier, outputTier: key === "seedance-2.6" && options.has_video_input ? `${tier}_input` : tier };
}
