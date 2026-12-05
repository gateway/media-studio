"use client";

import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import { ChevronDown } from "lucide-react";

type OptionSpace = {
  heights: number[];
  columns: number;
  gap: number;
  summaryHeight: number;
  promptHeight: number;
  groupHeight: number;
  overflow: number;
};

function rowsHeight(heights: number[], columns: number, gap: number) {
  let height = 0;
  for (let start = 0; start < heights.length; start += columns) {
    height += Math.max(...heights.slice(start, start + columns));
    if (start > 0) height += gap;
  }
  return height;
}

export function composerAdvancedVisibleCount(space: OptionSpace) {
  // Reconstruct the prompt height with the group collapsed. Promotion then has
  // the same budget before and after a field enters the normal document flow.
  const baseline = space.promptHeight + space.groupHeight - space.summaryHeight - space.overflow;
  const budget = Math.max(0, baseline * 0.15);
  let visible = 0;
  for (let count = 1; count <= space.heights.length; count += 1) {
    const summary = count < space.heights.length ? space.summaryHeight + space.gap : 0;
    const height = rowsHeight(space.heights.slice(0, count), space.columns, space.gap) + summary;
    if (height - space.summaryHeight <= budget + 1) visible = count;
  }
  return visible;
}

function gridSpace(group: HTMLElement) {
  const style = getComputedStyle(group);
  const tracks = style.gridTemplateColumns.startsWith("subgrid") && group.parentElement
    ? getComputedStyle(group.parentElement).gridTemplateColumns
    : style.gridTemplateColumns;
  return {
    columns: tracks.match(/[\d.]+px/g)?.length ?? 1,
    gap: parseFloat(style.rowGap) || 0,
  };
}

function railBottom(frame: HTMLElement, rail: HTMLElement) {
  return frame.getBoundingClientRect().bottom - (parseFloat(getComputedStyle(rail).paddingBottom) || 0);
}

function readOptionSpace(group: HTMLDivElement): OptionSpace | null {
  const content = group.closest(".studio-composer-content");
  const prompt = content?.querySelector<HTMLElement>(".studio-prompt-textarea");
  const controls = group.closest(".studio-composer-controls-bar");
  const rail = group.closest<HTMLElement>(".studio-composer-rail");
  const frame = rail?.parentElement;
  const summary = group.querySelector<HTMLElement>(".studio-composer-advanced-summary");
  if (!prompt || !controls || !rail || !frame || !summary) return null;
  return {
    ...gridSpace(group),
    heights: Array.from(group.querySelectorAll<HTMLElement>(".studio-composer-advanced-field"), (field) => field.getBoundingClientRect().height),
    summaryHeight: summary.getBoundingClientRect().height,
    promptHeight: prompt.getBoundingClientRect().height,
    groupHeight: group.getBoundingClientRect().height,
    overflow: Math.max(0, controls.getBoundingClientRect().bottom - railBottom(frame, rail)),
  };
}

function shouldMeasure(group: HTMLDivElement, expanded: boolean, openPicker: string | null) {
  if (expanded || openPicker) return false;
  return !group.contains(group.ownerDocument.activeElement);
}

function observeOptionLayout(observer: ResizeObserver, group: HTMLDivElement) {
  const content = group.closest(".studio-composer-content");
  const elements = [group, content, content?.querySelector(".studio-prompt-textarea"),
    group.closest(".studio-composer-rail")?.parentElement, ...group.children];
  for (const element of elements) {
    if (element) observer.observe(element);
  }
}

function useVisibleAdvancedOptions(
  ref: React.RefObject<HTMLDivElement | null>,
  expanded: boolean,
  openPicker: string | null,
  fieldKeys: string,
) {
  const [visible, setVisible] = useState(0);
  useEffect(() => {
    const group = ref.current;
    if (!group || !group.closest(".studio-create-stage-immersive")) return;
    let frame: number | null = null;
    const measure = () => {
      frame = null;
      if (!shouldMeasure(group, expanded, openPicker)) return;
      const desktop = window.innerWidth >= 768 && group.closest(".studio-create-stage-immersive");
      const space = desktop ? readOptionSpace(group) : null;
      const count = space && space.promptHeight > 0 ? composerAdvancedVisibleCount(space) : 0;
      setVisible((previous) => previous === count ? previous : count);
    };
    const schedule = () => {
      if (frame === null) frame = requestAnimationFrame(measure);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    if (observer) observeOptionLayout(observer, group);
    window.addEventListener("resize", schedule);
    group.addEventListener("focusout", schedule);
    schedule();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
      group.removeEventListener("focusout", schedule);
    };
  }, [expanded, fieldKeys, openPicker, ref]);
  return visible;
}

export function StudioComposerAdvancedOptions({ fields, openPicker }: {
  fields: ReactElement[];
  openPicker: string | null;
}) {
  const group = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const id = useId();
  const visible = useVisibleAdvancedOptions(group, expanded, openPicker, fields.map((field) => field.key).join("|"));
  const overflow = visible < fields.length;
  const controls = fields.map((field, index) => {
    const hidden = !expanded && index >= visible;
    return (
      <div key={`field:${field.key}`} className="studio-composer-advanced-field"
        data-hidden={hidden} aria-hidden={hidden || undefined} inert={hidden}>
        {field}
      </div>
    );
  });
  controls.splice(Math.min(visible, fields.length), 0,
    <button key="summary" type="button" className="studio-composer-advanced-summary" data-hidden={!overflow}
      aria-hidden={!overflow || undefined} inert={!overflow} aria-expanded={expanded}
      aria-controls={id} onClick={() => setExpanded((value) => !value)}>
      <span>Advanced settings</span>
      <ChevronDown aria-hidden="true" className={expanded ? "size-3.5 rotate-180" : "size-3.5"} />
    </button>,
  );
  return <div ref={group} id={id} className="studio-composer-advanced-options">{controls}</div>;
}
