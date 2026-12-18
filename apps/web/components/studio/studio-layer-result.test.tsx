// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { StudioLayerResultDetails } from "@/components/studio/studio-layer-result";
import type { MediaAsset } from "@/lib/types";

afterEach(cleanup);
function layerAsset(complete: boolean): MediaAsset {
  return { asset_id: "background", job_id: "saved-job", model_key: "nano-banana-3-layer-decomposition", created_at: "2026-12-13", project_id: "saved-project",
    payload: { graph: { output_metadata: { result_group: { group_id: "saved-job", complete, expected_count: 3, issues: [],
      slots: [0, 1, 2].map((ordinal) => ({ ordinal, label: ["Background", "Mug", "Ball"][ordinal],
        status: !complete && ordinal === 1 ? "download_failed" : "available",
        asset_id: !complete && ordinal === 1 ? null : `layer-${ordinal}`,
        original_path: !complete && ordinal === 1 ? null : `outputs/layer-${ordinal}.png`,
      })),
    } } } },
  };
}

it("offers original PNG downloads in provider order under the saved job identity", () => {
  render(<StudioLayerResultDetails asset={layerAsset(true)} />);
  expect(screen.getByRole("status").textContent).toBe("3 layers saved together.");
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Background Download", "Mug Download", "Ball Download"]);
  expect(screen.getByRole("link", { name: "Download Mug" }).getAttribute("href")).toContain("/api/control/files/outputs/layer-1.png?download=1");
  expect(screen.getByRole("region", { name: "Layer set" }).getAttribute("data-layer-group-id")).toBe("saved-job");
});

it("explains why editing is blocked and keeps the surviving third PNG downloadable", () => {
  render(<StudioLayerResultDetails asset={layerAsset(false)} />);
  expect(screen.getByRole("status").textContent).toContain("Editing is unavailable");
  expect(screen.queryByRole("link", { name: "Download Mug" })).toBeNull();
  expect(screen.getByRole("link", { name: "Download Ball" })).toBeTruthy();
  expect(screen.getAllByRole("listitem")[1].textContent).toContain("Unavailable");
});
