import { expect, it } from "vitest";
import { mapAssetRecord } from "@/lib/control-api-media";
import { studioLayerResult } from "@/lib/studio-layer-results";

function savedAsset(complete = true) {
  return mapAssetRecord(JSON.parse(JSON.stringify({
    asset_id: "mug", job_id: "layers-job", model_key: "nano-banana-3-layer-decomposition", created_at: "2026-12-13",
    payload_json: { graph: { output_index: 2, output_metadata: { result_group: {
      kind: "layers", group_id: "layers-job", complete, expected_count: 3, issues: complete ? [] : ["The middle file could not be downloaded."],
      slots: [2, 0, 1].map((ordinal) => ({ ordinal, label: ["Background", "Mug", "Ball"][ordinal],
        status: !complete && ordinal === 1 ? "download_failed" : "available",
        asset_id: !complete && ordinal === 1 ? null : `layer-${ordinal}`,
        original_path: !complete && ordinal === 1 ? null : `outputs/layer-${ordinal}.png`,
      })),
    } } } },
  })));
}

it("reopens the saved set from any member through the real asset mapper after reload", () => {
  const asset = savedAsset();
  const result = studioLayerResult(asset)!;
  expect(result.id).toBe("layers-job");
  expect(result.complete).toBe(true);
  expect(result.slots.map((slot) => slot.ordinal)).toEqual([0, 1, 2]);
  expect(result.slots.map((slot) => slot.label)).toEqual(["Background", "Mug", "Ball"]);
});

it("retains the gap and later download when a middle layer is missing", () => {
  const result = studioLayerResult(savedAsset(false))!;
  expect(result.complete).toBe(false);
  expect(result.slots[1].assetId).toBeNull();
  expect(result.slots[2].originalPath).toBe("outputs/layer-2.png");
  expect(result.issues).toEqual(["The middle file could not be downloaded."]);
});

it("never treats adjacent jobs as a single group", () => {
  const asset = savedAsset(); asset.job_id = "a-different-job";
  expect(studioLayerResult(asset)?.complete).toBe(false);
  expect(studioLayerResult(asset)?.id).toBe("a-different-job");
  expect(studioLayerResult(asset)?.slots).toEqual([]);
});

it("blocks editing old or truncated sets with unknown completeness", () => {
  const asset = savedAsset(); asset.payload = {};
  expect(studioLayerResult(asset)?.complete).toBe(false);
  expect(studioLayerResult(asset)?.slots).toEqual([]);
  const truncated = savedAsset();
  const graph = truncated.payload!.graph as { output_metadata: { result_group: { slots: unknown[] } } };
  graph.output_metadata.result_group.slots.pop();
  expect(studioLayerResult(truncated)?.complete).toBe(false);
});

it("leaves ordinary images outside the layer path", () => {
  const asset = savedAsset(); asset.model_key = "nano-banana-pro";
  expect(studioLayerResult(asset)).toBeNull();
});
