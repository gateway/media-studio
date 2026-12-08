import { useState } from "react";

import type { GuidanceMode } from "@/lib/studio-image-guidance";
import type { EditableImageGuidance, Mark } from "@/lib/studio-image-editor-marks";

type MarkHistory = { past: Mark[][]; current: Mark[]; future: Mark[][] };

function startingHistory(
  initial: EditableImageGuidance | null,
  mode: GuidanceMode,
): MarkHistory {
  return {
    past: [],
    current: initial?.mode === mode ? initial.marks : [],
    future: [],
  };
}

export function useStudioImageEditorHistory(
  initial: EditableImageGuidance | null,
  mode: GuidanceMode,
) {
  const [histories, setHistories] = useState(() => ({
    mask: startingHistory(initial, "mask"),
    markup: startingHistory(initial, "markup"),
  }));
  function updateHistory(update: (history: MarkHistory) => MarkHistory) {
    setHistories((previous) => ({
      ...previous,
      [mode]: update(previous[mode]),
    }));
  }
  const { current, past, future } = histories[mode];
  return {
    marks: current,
    canUndo: past.length > 0,
    canRedo: future.length > 0,
    commit: (marks: Mark[]) =>
      updateHistory((history) => ({
        past: [...history.past, history.current],
        current: marks,
        future: [],
      })),
    undo: () =>
      updateHistory((history) => ({
        past: history.past.slice(0, -1),
        current: history.past.at(-1) ?? history.current,
        future: [history.current, ...history.future],
      })),
    redo: () =>
      updateHistory((history) => ({
        past: [...history.past, history.current],
        current: history.future[0] ?? history.current,
        future: history.future.slice(1),
      })),
  };
}
