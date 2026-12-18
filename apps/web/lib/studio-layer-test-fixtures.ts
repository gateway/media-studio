import type { StudioLayerResult } from "./studio-layer-results";

export function layerGroup(count = 3): StudioLayerResult {
  return {
    id: "saved-job",
    complete: true,
    expectedCount: count,
    usage: null,
    issues: [],
    slots: Array.from({ length: count }, (_, ordinal) => ({
      ordinal,
      label: ["Background", "Mug", "Ball"][ordinal] ?? `Layer ${ordinal}`,
      assetId: `id-${ordinal}`,
      originalPath: `outputs/full-${ordinal}.png`,
      status: "available",
    })),
  };
}
