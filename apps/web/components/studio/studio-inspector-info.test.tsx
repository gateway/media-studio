// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioInspectorInfo } from "@/components/studio/studio-inspector-info";
import type { MediaAsset } from "@/lib/types";

const longToken =
  "ultra-long-generated-preset-name-without-natural-breaks-abcdefghijklmnopqrstuvwxyz-0123456789";

function renderInspectorInfo(
  options: { onUsePreset?: (presetIdOrKey: string) => void } = {},
) {
  const selectedAsset = {
    asset_id: "asset-1",
    created_at: "2026-06-08T12:00:00Z",
    generation_kind: "image",
    model_key: `model-${longToken}`,
    preset_key: `preset-${longToken}`,
    project_id: `project-${longToken}`,
    status: "completed",
    payload: {
      resolved_options: {
        headline_phrase: `headline-${longToken}`,
      },
    },
  } as MediaAsset;

  render(
    <StudioInspectorInfo
      selectedAsset={selectedAsset}
      projectLabel={`project-label-${longToken}`}
      onOpenProject={vi.fn()}
      presetLabel={`preset-label-${longToken}`}
      presetLoadKey={`preset-id-${longToken}`}
      onUsePreset={options.onUsePreset ?? vi.fn()}
      referencePreviews={[
        {
          key: "ref-1",
          label: `reference-${longToken}`,
          url: "/reference.png",
          kind: "images",
          posterUrl: null,
        },
      ]}
      onOpenReference={vi.fn()}
    />,
  );
}

afterEach(cleanup);

describe("StudioInspectorInfo", () => {
  it("allows long inspector values to wrap inside the information pane", () => {
    renderInspectorInfo();

    expect(screen.getByText(`model-${longToken}`).className).toContain(
      "[overflow-wrap:anywhere]",
    );
    expect(screen.getByText(`preset-label-${longToken}`).className).toContain(
      "[overflow-wrap:anywhere]",
    );
    expect(screen.getByText(`project-label-${longToken}`).className).toContain(
      "[overflow-wrap:anywhere]",
    );
    expect(screen.getByText(`headline-${longToken}`).className).toContain(
      "[overflow-wrap:anywhere]",
    );
    expect(screen.getByText(`reference-${longToken}`).className).toContain(
      "[overflow-wrap:anywhere]",
    );
  });

  it("loads the selected asset preset from the information pane", () => {
    const onUsePreset = vi.fn();
    renderInspectorInfo({ onUsePreset });

    screen.getByTitle("Load this preset into the Studio composer").click();

    expect(onUsePreset).toHaveBeenCalledWith(`preset-id-${longToken}`);
  });
});

it("keeps unknown metadata, the existing six-option limit and project navigation", () => {
  const onOpenProject = vi.fn();
  render(
    <StudioInspectorInfo
      selectedAsset={
        {
          asset_id: "unknown",
          project_id: "project-1",
          created_at: null,
          payload: {
            resolved_options: {
              one: "first-value",
              two: "second-value",
              three: "third-value",
              four: "fourth-value",
              five: "fifth-value",
              six: "sixth-value",
              seven: "seventh-value",
            },
          },
        } as unknown as MediaAsset
      }
      onOpenProject={onOpenProject}
    />,
  );
  expect(screen.getAllByText("Unknown")).toHaveLength(2);
  expect(screen.getByText("stored")).toBeTruthy();
  expect(screen.getByText("sixth-value")).toBeTruthy();
  expect(screen.queryByText("seventh-value")).toBeNull();
  screen.getByRole("button", { name: "project-1" }).click();
  expect(onOpenProject).toHaveBeenCalledWith("project-1");
});

it("shows the existing catalog label while preserving the raw model key as read-only metadata", () => {
  render(
    <StudioInspectorInfo
      selectedAsset={
        {
          asset_id: "labeled",
          model_key: "gpt-image-2-5-sunburst-text-to-image",
        } as MediaAsset
      }
      modelLabel="GPT Image 2.5 Sunburst"
    />,
  );
  expect(
    screen.getByText("GPT Image 2.5 Sunburst").closest("button"),
  ).toBeNull();
  expect(
    screen.getByText("gpt-image-2-5-sunburst-text-to-image").closest("button"),
  ).toBeNull();
  expect(screen.getByText("Model key")).toBeTruthy();
});

it.each([
  {
    count: 9,
    duration: 1.8,
    expectedCount: "9 (2 requested)",
    expectedDuration: "1.8 s (0.4 s requested)",
  },
  {
    count: 2,
    duration: 0.4,
    expectedCount: "2",
    expectedDuration: "0.4 s",
  },
  {
    count: 2,
    duration: 0.6,
    expectedCount: "2",
    expectedDuration: "0.6 s (0.4 s requested)",
  },
  {
    count: undefined,
    duration: undefined,
    expectedCount: null,
    expectedDuration: null,
  },
])(
  "reports measured GIF metadata with $count frames and $duration s per loop",
  ({ count, duration, expectedCount, expectedDuration }) => {
    render(
      <StudioInspectorInfo
        selectedAsset={{
          asset_id: "gif",
          created_at: "2026-11-13",
          hero_original_path: "outputs/output.gif",
          payload: {
            options: { frame_count: 2, frame_duration_ms: 200 },
            outputs: [
              { duration_seconds: duration, metadata: { frame_count: count } },
            ],
          },
        }}
      />,
    );
    expect(
      screen.queryByText("Actual frame count")?.nextElementSibling
        ?.textContent ?? null,
    ).toBe(expectedCount);
    expect(
      screen.queryByText("Actual loop duration")?.nextElementSibling
        ?.textContent ?? null,
    ).toBe(expectedDuration);
  },
);
