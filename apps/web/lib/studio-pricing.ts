import { isReferenceVideoPricingModel, referenceVideoPricingOptions, legacySeedancePricingOptions, estimateReferenceVideoPricing } from "@/lib/studio-reference-video-pricing";
import { SEGMENT_MODEL, segmentImageCount } from "@/lib/studio-segment";
import { isLayerDecomposition, layerImageCount } from "@/lib/studio-layers";
import type { MediaAsset, MediaValidationResponse } from "@/lib/types";
import { formatCreditsAmount, formatUsdAmount, isRecord } from "@/lib/utils";
import type { AttachmentRecord } from "@/lib/media-studio-contract";
import { isSeedanceModel } from "@/lib/seedance-model";
import { motionVideoDurationFromAsset, motionVideoDurationFromAttachments } from "@/lib/studio-motion-validation";

function pricingOptionValue(value: unknown) {
  if (value == null) {
    return "__missing__";
  }
  if (typeof value === "boolean") {
    return value ? "true" : "false";
  }
  return String(value).toLowerCase();
}

function pricingNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return null;
}

function isKlingMotionControlModel(modelKey: string | null | undefined) {
  const normalized = String(modelKey ?? "").trim().toLowerCase();
  return normalized === "kling-2.6-motion" || normalized === "kling-3.0-motion";
}

function multiplyPricingValue(value: unknown, multiplier: number) {
  const numericValue = pricingNumber(value);
  return numericValue != null ? numericValue * multiplier : null;
}

export function deriveStudioPricingOptions({
  modelKey,
  options,
  attachments = [],
  sourceAsset = null,
}: {
  modelKey: string | null | undefined;
  options: Record<string, unknown>;
  attachments?: Array<Pick<AttachmentRecord, "kind" | "durationSeconds" | "referenceRecord">>;
  sourceAsset?: MediaAsset | null;
}) {
  const derived = { ...options };

  if (modelKey === "kling-3.0-t2v" || modelKey === "kling-3.0-i2v") {
    Object.assign(derived, deriveKling30PricingOptions(options));
  }

  if (isReferenceVideoPricingModel(modelKey)) return referenceVideoPricingOptions(String(modelKey), options, attachments, sourceAsset);
  if (isSeedanceModel(modelKey)) {
    Object.assign(derived, legacySeedancePricingOptions(options, attachments.some((item) => item.kind === "videos") || sourceAsset?.generation_kind === "video"));
  }

  if (isKlingMotionControlModel(modelKey)) {
    const durationSeconds =
      motionVideoDurationFromAttachments(attachments) ?? motionVideoDurationFromAsset(sourceAsset);
    if (durationSeconds != null) {
      derived.duration = Math.ceil(durationSeconds);
    }
  }

  return derived;
}

function deriveKling30PricingOptions(options: Record<string, unknown>) {
  const mode = pricingOptionValue(options.mode ?? "std");
  const resolution = mode === "std" ? "720p" : mode === "pro" ? "1080p" : mode;
  const sound = pricingOptionValue(options.sound ?? true);
  return { pricing_variant: `${resolution}_${sound}` };
}

function modelPricingRule(snapshot: Record<string, unknown> | null | undefined, modelKey: string | null | undefined) {
  if (!modelKey || !Array.isArray(snapshot?.rules)) return null;
  return snapshot.rules.find((rule) => isRecord(rule) && rule.model_key === modelKey);
}

export function studioUsageBasedPricing(snapshot: Record<string, unknown> | null | undefined, modelKey: string) {
  const rule: unknown = modelPricingRule(snapshot, modelKey);
  return isRecord(rule) && rule.billing_unit === "million_tokens";
}

export function estimateFromPricingSnapshot(
  pricingSnapshot: Record<string, unknown> | null | undefined,
  modelKey: string | null | undefined,
  options: Record<string, unknown>,
  outputCount: number,
) {
  const rule: unknown = modelPricingRule(pricingSnapshot, modelKey);
  if (!isRecord(rule)) {
    return { estimatedCredits: null, estimatedCostUsd: null };
  }

  if (isReferenceVideoPricingModel(modelKey)) return estimateReferenceVideoPricing(rule, String(modelKey), options, outputCount);
  let estimatedCredits = pricingNumber(rule.base_credits);
  let estimatedCostUsd = pricingNumber(rule.base_cost_usd);

  const pricingOptions = snapshotPricingOptions(modelKey, options);

  const multipliers = isRecord(rule.multipliers) ? rule.multipliers : null;
  if (multipliers) {
    for (const [optionKey, valueMap] of Object.entries(multipliers)) {
      if (!isRecord(valueMap)) {
        continue;
      }
      const multiplier =
        pricingNumber(valueMap[pricingOptionValue(pricingOptions[optionKey])]) ??
        secondBillingDurationMultiplier(rule, optionKey, pricingOptions);
      if (multiplier == null) {
        continue;
      }
      if (estimatedCredits != null) {
        estimatedCredits *= multiplier;
      }
      if (estimatedCostUsd != null) {
        estimatedCostUsd *= multiplier;
      }
    }
  }

  const addersCredits = isRecord(rule.adders_credits) ? rule.adders_credits : null;
  if (addersCredits) {
    for (const [optionKey, valueMap] of Object.entries(addersCredits)) {
      if (!isRecord(valueMap)) {
        continue;
      }
      const creditAdder = pricingNumber(valueMap[pricingOptionValue(options[optionKey])]);
      if (creditAdder == null) {
        continue;
      }
      estimatedCredits = (estimatedCredits ?? 0) + creditAdder;
    }
  }

  const addersCostUsd = isRecord(rule.adders_cost_usd) ? rule.adders_cost_usd : null;
  if (addersCostUsd) {
    for (const [optionKey, valueMap] of Object.entries(addersCostUsd)) {
      if (!isRecord(valueMap)) {
        continue;
      }
      const costAdder = pricingNumber(valueMap[pricingOptionValue(options[optionKey])]);
      if (costAdder == null) {
        continue;
      }
      estimatedCostUsd = (estimatedCostUsd ?? 0) + costAdder;
    }
  }

  const resolvedOutputCount = pricingImageMultiplier(modelKey, options, outputCount);
  return {
    estimatedCredits: estimatedCredits != null ? estimatedCredits * resolvedOutputCount : null,
    estimatedCostUsd: estimatedCostUsd != null ? estimatedCostUsd * resolvedOutputCount : null,
  };
}

function pricingImageMultiplier(modelKey: string | null | undefined, options: Record<string, unknown>, outputCount: number) {
  return modelKey === SEGMENT_MODEL ? segmentImageCount(options) : isLayerDecomposition(modelKey) ? layerImageCount(options) : Math.max(1, outputCount || 1);
}

function secondBillingDurationMultiplier(
  rule: Record<string, unknown>,
  optionKey: string,
  options: Record<string, unknown>,
) {
  if (optionKey !== "duration" || pricingOptionValue(rule.billing_unit) !== "second") {
    return null;
  }
  const duration = pricingNumber(options.duration);
  return duration != null && duration > 0 ? Math.ceil(duration) : null;
}

export function resolveStudioPricingDisplay(
  validation: MediaValidationResponse | null,
  localPricingEstimate: { estimatedCredits: number | null; estimatedCostUsd: number | null },
  outputCount: number,
) {
  const resolvedOutputCount = Math.max(1, outputCount || 1);
  const validationPricingSummary = isRecord(validation?.pricing_summary)
    ? (validation.pricing_summary as Record<string, unknown>)
    : isRecord(validation?.preflight?.pricing_summary)
      ? (validation.preflight.pricing_summary as Record<string, unknown>)
      : null;
  const validationOutputCount = pricingNumber(validationPricingSummary?.output_count);
  const validationPricingTotal = isRecord(validationPricingSummary?.total)
    ? (validationPricingSummary.total as Record<string, unknown>)
    : null;
  const validationPricingPerOutput = isRecord(validationPricingSummary?.per_output)
    ? (validationPricingSummary.per_output as Record<string, unknown>)
    : null;
  const preflightEstimatedCost = isRecord(validation?.preflight?.estimated_cost)
    ? (validation.preflight.estimated_cost as Record<string, unknown>)
    : null;
  const validationPricingMatchesOutputCount =
    validationOutputCount == null || validationOutputCount === resolvedOutputCount;
  const estimatedCreditsFromValidation = validationPricingMatchesOutputCount
    ? validationPricingTotal?.estimated_credits
    : multiplyPricingValue(validationPricingPerOutput?.estimated_credits, resolvedOutputCount);
  const estimatedCostUsdFromValidation = validationPricingMatchesOutputCount
    ? validationPricingTotal?.estimated_cost_usd
    : multiplyPricingValue(validationPricingPerOutput?.estimated_cost_usd, resolvedOutputCount);
  const estimatedCreditsValue =
    estimatedCreditsFromValidation ??
    localPricingEstimate.estimatedCredits ??
    validation?.preflight?.estimated_cost_credits ??
    preflightEstimatedCost?.estimated_credits;
  const estimatedCostUsdValue =
    estimatedCostUsdFromValidation ??
    localPricingEstimate.estimatedCostUsd ??
    preflightEstimatedCost?.estimated_cost_usd;
  const estimatedCredits = formatCreditsAmount(estimatedCreditsValue, { fallback: null });
  const estimatedCostUsd = formatUsdAmount(estimatedCostUsdValue, null, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return {
    estimatedCredits,
    estimatedCostUsd,
    generatePriceLabel: formatGeneratePrice(estimatedCostUsd, estimatedCredits, validationPricingSummary?.billing_unit),
  };
}

function formatGeneratePrice(usd: string | null, credits: string | null, billingUnit: unknown) {
  const price = usd ?? (credits ? `${credits} credits` : null);
  return price && billingUnit === "million_tokens" ? `~${price}` : price;
}

function snapshotPricingOptions(key: string | null | undefined, options: Record<string, unknown>) {
  return ["kling-3.0-t2v", "kling-3.0-i2v"].includes(String(key)) ? { ...options, ...deriveKling30PricingOptions(options) } : options;
}
