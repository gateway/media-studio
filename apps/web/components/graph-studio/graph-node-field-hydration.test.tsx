// @vitest-environment jsdom

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GraphNodeFieldControl } from "./graph-node-field";
import type { GraphNodeDefinition } from "./types";

const definition: GraphNodeDefinition = {
  type: "preset.render",
  title: "Media Preset",
  category: "Preset",
  fields: [{ id: "preset_id", label: "Media Preset", type: "preset_picker" }],
  ports: { inputs: [], outputs: [] },
  source: { lazy_catalog: true },
};

function detail(presetId: string) {
  return new Response(
    JSON.stringify({
      ok: true,
      preset: { preset_id: presetId, label: presetId },
    }),
  );
}

function deferredResponse() {
  let resolve!: (value: Response) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<Response>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function setup() {
  const onSetFields = vi.fn();
  const onFieldChange = vi.fn();
  const control = (presetId: string, nodeId = "preset-node") => (
    <GraphNodeFieldControl
      nodeId={nodeId}
      definition={definition}
      nodeFields={{ preset_id: presetId }}
      field={definition.fields[0]}
      value={presetId}
      onFieldChange={onFieldChange}
      onSetFields={onSetFields}
    />
  );
  const view = render(control("preset-a"));
  return { ...view, control, onSetFields, onFieldChange };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("saved preset detail hydration", () => {
  it.each(["network", "invalid-json", "http", "payload", "missing-preset"])(
    "shows a retry for %s failure and hydrates the saved selection on retry",
    async (failure) => {
      const fetchMock = vi
        .fn()
        .mockImplementationOnce(() => {
          if (failure === "network")
            return Promise.reject(new Error("Offline"));
          if (failure === "invalid-json")
            return Promise.resolve(new Response("not json"));
          if (failure === "http")
            return Promise.resolve(
              new Response("unavailable", { status: 503 }),
            );
          return Promise.resolve(
            new Response(
              JSON.stringify(
                failure === "payload" ? { ok: false } : { ok: true },
              ),
            ),
          );
        })
        .mockResolvedValueOnce(detail("preset-a"));
      vi.stubGlobal("fetch", fetchMock);
      const { onSetFields, onFieldChange } = setup();
      expect((await screen.findByRole("alert")).textContent).toContain(
        "Unable to load selected preset details.",
      );
      expect(onSetFields).not.toHaveBeenCalled();
      fireEvent.click(
        screen.getByRole("button", { name: "Retry loading preset" }),
      );
      await waitFor(() =>
        expect(onSetFields).toHaveBeenCalledWith("preset-node", {
          __preset_catalog_item_json: expect.objectContaining({
            preset_id: "preset-a",
          }),
        }),
      );
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        "/api/control/media-presets/preset-a",
        "/api/control/media-presets/preset-a",
      ]);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(onFieldChange).not.toHaveBeenCalled();
    },
  );

  it.each(["success", "failure"])(
    "ignores stale %s after the saved selection changes",
    async (outcome) => {
      const older = deferredResponse();
      const current = deferredResponse();
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockReturnValueOnce(older.promise)
          .mockReturnValueOnce(current.promise),
      );
      const { rerender, control, onSetFields } = setup();
      rerender(control("preset-b"));
      await act(async () => {
        if (outcome === "success") older.resolve(detail("preset-a"));
        else older.reject(new Error("Stale failure"));
      });
      expect(onSetFields).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
      await act(async () => current.resolve(detail("preset-b")));
      expect(onSetFields).toHaveBeenCalledTimes(1);
      expect(onSetFields).toHaveBeenCalledWith("preset-node", {
        __preset_catalog_item_json: expect.objectContaining({
          preset_id: "preset-b",
        }),
      });
    },
  );

  it("clears old failure feedback on a new selection", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockRejectedValueOnce(new Error("Offline"))
        .mockResolvedValueOnce(detail("preset-b")),
    );
    const { rerender, control, onSetFields } = setup();
    await screen.findByRole("alert");
    rerender(control("preset-b"));
    await waitFor(() => expect(onSetFields).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["success", "failure"])(
    "ignores %s after unmount",
    async (outcome) => {
      const pending = deferredResponse();
      vi.stubGlobal("fetch", vi.fn().mockReturnValueOnce(pending.promise));
      const { unmount, onSetFields } = setup();
      unmount();
      await act(async () => {
        if (outcome === "success") pending.resolve(detail("preset-a"));
        else pending.reject(new Error("Unmounted"));
      });
      expect(onSetFields).not.toHaveBeenCalled();
    },
  );
});
