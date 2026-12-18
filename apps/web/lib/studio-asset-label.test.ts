import { expect, it } from "vitest";
import { studioAssetLabel } from "@/lib/studio-asset-label";
import { mapAssetRecord, mapAssetSummaryRecord } from "@/lib/control-api-media";

it("uses the persisted layer identity after detail reload instead of its empty prompt", () => {
  const slots = ["Background", "Mug", "Ball"].map((label, ordinal) => ({ ordinal, label, status: "available", asset_id: `layer-${ordinal}`, original_path: `output/${ordinal}.png` }));
  for (const ordinal of [2, 0, 1]) {
    const raw = JSON.parse(JSON.stringify({ asset_id: `layer-${ordinal}`, job_id: "set", model_key: "nano-banana-3-layer-decomposition", created_at: "2026-12-13", prompt_summary: "",
      payload_json: { graph: { output_index: ordinal + 1, output_metadata: { result_group: { group_id: "set", complete: true, expected_count: 3, slots } } } } }));
    const asset = mapAssetRecord(raw);
    expect(studioAssetLabel(asset)).toBe(["Background", "Mug", "Ball"][ordinal]);
    expect(asset.prompt_summary).toBe("");
  }
});

it("retains the compact projection label through the real summary mapper", () => {
  const asset = mapAssetSummaryRecord({ asset_id: "layer-2", model_key: "nano-banana-3-layer-decomposition", created_at: "2026-12-13", display_label: "Ball", prompt_summary: "" });
  expect(studioAssetLabel(asset)).toBe("Ball");
  expect(asset.prompt_summary).toBe("");
});

it("gives promptless upscale and ordinary blank images readable names without raw keys", () => {
  const asset = mapAssetRecord({ asset_id: "upscaled", created_at: "2026-12-13", model_key: "nano-banana-3-upscale", generation_kind: "image", prompt_summary: "" });
  expect(studioAssetLabel(asset)).toBe("Upscaled image");
  expect(asset.prompt_summary).toBe("");
  expect(studioAssetLabel({ ...asset, model_key: "unknown-raw-key", prompt_summary: "  " })).toBe("Generated image");
});

it("preserves a supplied ordinary gallery label while keeping promptless tool labels", () => {
  const asset = { asset_id: "vector", created_at: "2026-12-15", generation_kind: "image" };
  expect(studioAssetLabel(asset, "Seed bank emblem")).toBe("Seed bank emblem");
  expect(studioAssetLabel({ ...asset, model_key: "nano-banana-3-upscale" }, "Fallback")).toBe("Upscaled image");
});
