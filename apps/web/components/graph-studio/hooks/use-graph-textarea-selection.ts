"use client";

import { useLayoutEffect, type RefObject } from "react";

export function useGraphTextareaSelection(
  value: string,
  textareaRef: RefObject<HTMLTextAreaElement | null>,
  selectionRef: RefObject<{ start: number; end: number } | null>,
) {
  useLayoutEffect(() => {
    const selection = selectionRef.current;
    const textarea = textareaRef.current;
    if (!selection || !textarea || document.activeElement !== textarea) return;
    const start = Math.min(selection.start, textarea.value.length);
    const end = Math.min(selection.end, textarea.value.length);
    textarea.setSelectionRange(start, end);
  }, [value, textareaRef, selectionRef]);
}
