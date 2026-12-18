import { useEffect, useRef, useState, type PointerEvent } from "react";

type Sort = {
  id: string;
  pointer: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  active: boolean;
  to: number;
};

export function useStudioLayerSort(onMove: (id: string, to: number) => void) {
  const stack = useRef<HTMLOListElement>(null);
  const gesture = useRef<Sort | null>(null);
  const [cue, setCue] = useState<{ id: string; to: number } | null>(null);
  const moved = useRef(false);
  function cancel() {
    gesture.current = null;
    setCue(null);
  }
  useEffect(() => {
    if (!cue) return;
    let frame = 0;
    function scroll() {
      const element = stack.current,
        drag = gesture.current;
      if (element && drag) {
        const to = scrollSortTarget(element, drag);
        drag.to = to;
        setCue((previous) =>
          previous?.to === to ? previous : { id: drag.id, to },
        );
      }
      frame = requestAnimationFrame(scroll);
    }
    frame = requestAnimationFrame(scroll);
    return () => cancelAnimationFrame(frame);
  }, [cue]);
  function start(event: PointerEvent<HTMLElement>, id: string, index: number) {
    if (event.button !== 0) return;
    gesture.current = {
      id,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      to: index,
    };
    moved.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (
      Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 5 &&
      !drag.active
    )
      return;
    drag.active = true;
    moved.current = true;
    setCue((previous) => previous ?? { id: drag.id, to: drag.to });
  }
  function finish(event: PointerEvent<HTMLElement>) {
    const drag = gesture.current;
    if (!drag || event.pointerId !== drag.pointer) return;
    if (drag.active) onMove(drag.id, scrollSortTarget(stack.current!, drag));
    cancel();
  }
  return {
    stack,
    cue,
    start,
    cancel,
    moved,
    handlers: {
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    },
  };
}

function scrollSortTarget(element: HTMLOListElement, drag: Sort) {
  const horizontal = getComputedStyle(element).flexDirection === "row";
  const bounds = element.getBoundingClientRect();
  const point = horizontal ? drag.x : drag.y;
  const start = horizontal ? bounds.left : bounds.top,
    end = horizontal ? bounds.right : bounds.bottom;
  const delta = point < start + 30 ? -8 : point > end - 30 ? 8 : 0;
  if (horizontal) element.scrollLeft += delta;
  else element.scrollTop += delta;
  return nearestRow(element, point, horizontal);
}

function nearestRow(
  element: HTMLOListElement,
  point: number,
  horizontal: boolean,
) {
  let to = 0,
    distance = Infinity;
  Array.from(element.children).forEach((row, index) => {
    const rect = row.getBoundingClientRect();
    const center = horizontal
      ? (rect.left + rect.right) / 2
      : (rect.top + rect.bottom) / 2;
    if (Math.abs(point - center) < distance) {
      distance = Math.abs(point - center);
      to = index;
    }
  });
  return to;
}
