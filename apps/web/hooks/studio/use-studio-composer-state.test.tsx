// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FLOATING_COMPOSER_STATUS_FADE_MS, FLOATING_COMPOSER_STATUS_MS } from "@/lib/media-studio-contract";
import { useStudioComposerState } from "./use-studio-composer-state";

const options = { initialDraft: null, enabledModels: [], studioReadyModels: [], models: [] };
afterEach(() => { cleanup(); vi.useRealTimers(); });

it("keeps a replacement banner visible when the previous fade would have cleared it", () => {
  vi.useFakeTimers();
  const { result } = renderHook(() => useStudioComposerState(options));
  act(() => result.current.showFloatingComposerBanner({ tone: "warning", text: "First" }));
  act(() => { vi.advanceTimersByTime(FLOATING_COMPOSER_STATUS_MS); });
  expect(result.current.values.floatingComposerStatus?.visible).toBe(false);
  act(() => result.current.showFloatingComposerBanner({ tone: "healthy", text: "Replacement" }, 1000));
  act(() => { vi.advanceTimersByTime(FLOATING_COMPOSER_STATUS_FADE_MS); });
  expect(result.current.values.floatingComposerStatus).toMatchObject({ text: "Replacement", visible: true });
  act(() => { vi.advanceTimersByTime(1000 - FLOATING_COMPOSER_STATUS_FADE_MS); });
  expect(result.current.values.floatingComposerStatus?.visible).toBe(false);
  act(() => { vi.advanceTimersByTime(FLOATING_COMPOSER_STATUS_FADE_MS); });
  expect(result.current.values.floatingComposerStatus).toBeNull();
});

it("cancels both banner timers when cleared or unmounted", () => {
  vi.useFakeTimers();
  const { result, unmount } = renderHook(() => useStudioComposerState(options));
  act(() => result.current.showFloatingComposerBanner({ tone: "warning", text: "First" }));
  act(() => result.current.showFloatingComposerBanner(null));
  expect(result.current.values.floatingComposerStatus).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
  act(() => result.current.showFloatingComposerBanner({ tone: "warning", text: "Second" }));
  act(() => { vi.advanceTimersByTime(FLOATING_COMPOSER_STATUS_MS); });
  expect(vi.getTimerCount()).toBe(1);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
