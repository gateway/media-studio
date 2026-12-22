import { happywanChoiceAllowed } from "./happywan-resolution-constraints";
import { describe, expect, it } from "vitest";
import { isFrameReferenceVideoModel, isSeedanceModel } from "./seedance-model";
import { happywanModelChoices, happywanResolutionSchema, happywanResolutionSelection } from "./studio-happywan";
import { buildNormalizedStudioOptions } from "./studio-options";
import { deriveStudioModelSupport } from "./studio-model-support";
import { seedanceInputError } from "./studio-composer-requirements";
import { inferInputPattern, seedanceReferenceTokenGuide } from "./media-studio-helpers";
import { deriveStudioPricingOptions, estimateFromPricingSnapshot } from "./studio-pricing";
import type { MediaModelSummary } from "./types";

const model = (key: string) => ({ key, label: key, generation_kind: "video", defaults: {},
  input_patterns: ["prompt_only", "single_image", "first_last_frames", "multimodal_reference"],
  image_inputs: { required_max: key.startsWith("happywan") ? 50 : 30 }, video_inputs: { required_max: 10 }, audio_inputs: { required_max: 10 },
  options: { resolution: { type: "enum", allowed: ["720P", "1080P"], default: "1080P" } },
} as MediaModelSummary);

describe("new video model contracts", () => {
  it.each(["seedance-2.6", "happywan", "happywan-prime"])("exposes %s using frame/reference inputs at 720p", (key) => {
    expect(isFrameReferenceVideoModel(key)).toBe(true);
    expect(deriveStudioModelSupport(model(key)).exposed).toBe(true);
    expect(String(buildNormalizedStudioOptions(model(key), {}).resolution).toLowerCase()).toBe("720p");
    expect(buildNormalizedStudioOptions(model(key), { resolution: "1080P" }).resolution).toBe("1080P");
  });
  it("keeps Seedance membership precise and HappyWan family choices distinct underneath", () => {
    expect(isSeedanceModel("happywan")).toBe(false);
    expect(isFrameReferenceVideoModel("seedance-9.0")).toBe(false);
    expect(happywanModelChoices([{ value: "happywan-prime", label: "Prime" }, { value: "happywan", label: "Standard" }])).toEqual([{ value: "happywan", label: "HappyWan" }]);
    expect(happywanResolutionSelection("prime:4K")).toEqual({ modelKey: "happywan-prime", resolution: "4K" });
    expect(happywanResolutionSelection("prime:720P").modelKey).toBe("happywan-prime");
    expect(happywanResolutionSelection("720P").modelKey).toBe("happywan");
    expect(happywanResolutionSchema({}).effective_choices).toContain("prime:720P");
  });
  it("allows HappyWan end-only frames while preserving Seedance and mixed-mode validation", () => {
    const end = { kind: "images", role: "last_frame" } as never;
    expect(seedanceInputError(model("happywan"), [end])).toBeNull();
    expect(inferInputPattern(model("happywan"), [end], null)).toBe("single_image");
    expect(seedanceInputError(model("seedance-2.6"), [end])).toMatch(/start frame/);
    expect(seedanceInputError(model("happywan"), [end, { kind: "videos", role: "reference" } as never])).toMatch(/either frames or references/);
    expect(seedanceReferenceTokenGuide([{ kind: "images", role: "reference" }, { kind: "images", role: "reference" }, { kind: "videos", role: "reference" }], "happywan")).toEqual(["Image1", "Image2", "Video1"]);
  });
  it.each(["seedance-2.6", "happywan", "happywan-prime"])("includes rounded aggregate input seconds for %s", (key) => {
    const snapshot = { rules: [{ model_key: key, base_credits: 1, base_cost_usd: 0.005, billing_unit: "second",
      multipliers: { duration: { "-1": 45 }, pricing_variant: { "720p": 2, "720p_input": 3 } } }] };
    const options = deriveStudioPricingOptions({ modelKey: key, options: { resolution: "720P", duration: 5 },
      attachments: [{ kind: "videos", durationSeconds: 2.1 }, { kind: "videos", durationSeconds: 3.1 }] as never });
    expect(options.pricing_input_seconds).toBe(6);
    const result = estimateFromPricingSnapshot(snapshot, key, options, 1);
    expect(result.estimatedCredits).toBe(key === "seedance-2.6" ? 33 : 28);
    expect(result.estimatedCostUsd).toBeCloseTo((key === "seedance-2.6" ? 33 : 28) * 0.005);
  });
  it("budgets missing video duration conservatively and refuses unknown resolution rates", () => {
    const options = deriveStudioPricingOptions({ modelKey: "happywan", options: {}, attachments: [{ kind: "videos" }] as never });
    expect(options.pricing_input_seconds).toBe(45);
    expect(estimateFromPricingSnapshot({ rules: [{ model_key: "happywan", base_credits: 1, multipliers: {} }] }, "happywan", { resolution: "4K" }, 1).estimatedCredits).toBeNull();
  });
});

it("filters 4K-only HappyWan ratios and non-MP4 choices", () => {
  expect(happywanChoiceAllowed("aspect_ratio", "UHD", "720P")).toBe(false);
  expect(happywanChoiceAllowed("aspect_ratio", "DCI", "1080P")).toBe(false);
  expect(happywanChoiceAllowed("aspect_ratio", "UHD", "4K")).toBe(true);
  expect(happywanChoiceAllowed("output_format", "mov", "4K")).toBe(false);
  expect(happywanChoiceAllowed("output_format", "mov", "720P")).toBe(true);
});
