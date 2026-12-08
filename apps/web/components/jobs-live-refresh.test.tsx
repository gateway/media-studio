// @vitest-environment jsdom
import { Suspense, use, useState } from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JobsLiveRefresh } from "@/app/jobs/jobs-live-refresh";
import { STUDIO_POLL_INTERVAL_MS } from "@/lib/studio-polling";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

function Snapshot({ value }: { value: Promise<string> | null }) {
  return <p>{value ? use(value) : "Idle: 0 running, 0 queued"}</p>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  router.refresh.mockReset();
});

async function tick(ms = STUDIO_POLL_INTERVAL_MS) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function visibility(state: DocumentVisibilityState) {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

describe("Jobs live snapshot refresh", () => {
  it("discovers external work from idle and waits for each server snapshot before reading again", async () => {
    const snapshots = [Promise.withResolvers<string>(), Promise.withResolvers<string>(), Promise.withResolvers<string>()];
    let next = 0;
    function Jobs() {
      const [value, setValue] = useState<Promise<string> | null>(null);
      router.refresh.mockImplementation(() => { setValue(snapshots[next++].promise); });
      return <><JobsLiveRefresh /><Suspense fallback="Loading"><Snapshot value={value} /></Suspense></>;
    }
    render(<Jobs />);
    expect(screen.getByText("Idle: 0 running, 0 queued")).toBeTruthy();
    await tick();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await tick(STUDIO_POLL_INTERVAL_MS * 10);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    await act(async () => { snapshots[0].resolve("Queued: 0 running, 2 queued"); });
    expect(screen.getByText("Queued: 0 running, 2 queued")).toBeTruthy();
    await tick();
    await act(async () => { snapshots[1].resolve("Processing: 1 running, 0 queued, 1 output"); });
    expect(screen.getByText("Processing: 1 running, 0 queued, 1 output")).toBeTruthy();
    await tick();
    await act(async () => { snapshots[2].resolve("Completed: 0 running, 0 queued, 2 outputs"); });
    expect(screen.getByText("Completed: 0 running, 0 queued, 2 outputs")).toBeTruthy();
    expect(router.refresh).toHaveBeenCalledTimes(3);
  });

  it("pauses while hidden, resumes when visible, and stops after unmount", async () => {
    const view = render(<JobsLiveRefresh />);
    visibility("hidden");
    await tick(STUDIO_POLL_INTERVAL_MS * 3);
    expect(router.refresh).not.toHaveBeenCalled();
    visibility("visible");
    await tick();
    expect(router.refresh).toHaveBeenCalledTimes(1);
    view.unmount();
    visibility("visible");
    await tick(STUDIO_POLL_INTERVAL_MS * 3);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });

  it("does not restart a pending refresh when visibility changes or after unmount", async () => {
    const pending = Promise.withResolvers<string>();
    function Jobs() {
      const [value, setValue] = useState<Promise<string> | null>(null);
      router.refresh.mockImplementation(() => { setValue(pending.promise); });
      return <><JobsLiveRefresh /><Suspense><Snapshot value={value} /></Suspense></>;
    }
    const view = render(<Jobs />);
    await tick();
    visibility("hidden");
    visibility("visible");
    await tick(STUDIO_POLL_INTERVAL_MS * 3);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => { pending.resolve("Completed"); });
    await tick(STUDIO_POLL_INTERVAL_MS * 3);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
