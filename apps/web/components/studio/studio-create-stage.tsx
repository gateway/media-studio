"use client";

import {
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { useHorizontalSplitter } from "@/components/ui/use-horizontal-splitter";

type StudioCreateStageProps = {
  immersive: boolean;
  composerCollapsed: boolean;
  inspectorOpen?: boolean;
  onToggleComposerCollapsed: () => void;
  children: ReactNode;
};

const COMPOSER_MIN_WIDTH = 266;
const GALLERY_MIN_WIDTH = 480;
const COMPOSER_MAX_WIDTH = 600;

function subscribeToViewport(callback: () => void) {
  window.addEventListener("resize", callback);
  return () => window.removeEventListener("resize", callback);
}

function viewportWidth() {
  return window.innerWidth;
}

function initialComposerWidth(viewport: number) {
  return viewport < 1024
    ? Math.max(COMPOSER_MIN_WIDTH, Math.min(304, Math.round(viewport * 0.33)))
    : Math.max(328, Math.min(400, Math.round(viewport * 0.28)));
}

export function StudioCreateStage({
  immersive,
  composerCollapsed,
  inspectorOpen,
  onToggleComposerCollapsed,
  children,
}: StudioCreateStageProps) {
  const viewport = useSyncExternalStore(
    subscribeToViewport,
    viewportWidth,
    () => 0,
  );
  const [preferredWidth, setPreferredWidth] = useState<number>();
  const desktop = immersive && viewport >= 768;
  const maxWidth = Math.max(
    COMPOSER_MIN_WIDTH,
    Math.min(COMPOSER_MAX_WIDTH, viewport - GALLERY_MIN_WIDTH),
  );
  const width = Math.min(
    preferredWidth ?? initialComposerWidth(viewport),
    maxWidth,
  );
  const layout = immersive ? "immersive" : "framed";

  return (
    <div
      id="create"
      style={
        desktop
          ? ({ "--studio-rail-size": `${width}px` } as CSSProperties)
          : undefined
      }
      className={`studio-create-stage studio-create-stage-${layout}`}
    >
      <div
        className={`studio-create-stage-body studio-create-stage-body-${layout}`}
      >
        <div className="studio-create-stage-atmosphere" />
        <div className="studio-create-stage-vignette" />
        {desktop && !inspectorOpen && (
          <StudioComposerDivider
            collapsed={composerCollapsed}
            width={width}
            maxWidth={maxWidth}
            onResize={setPreferredWidth}
            onToggle={onToggleComposerCollapsed}
          />
        )}
        {children}
      </div>
    </div>
  );
}

function StudioComposerDivider({
  collapsed,
  width,
  maxWidth,
  onResize,
  onToggle,
}: {
  collapsed: boolean;
  width: number;
  maxWidth: number;
  onResize: (width: number) => void;
  onToggle: () => void;
}) {
  const press = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const splitterProps = useHorizontalSplitter({
    label: "Resize Studio composer",
    width,
    minWidth: COMPOSER_MIN_WIDTH,
    maxWidth,
    growTowards: "right",
    enabled: !collapsed,
    onResize,
  });
  const label = collapsed ? "Expand Studio composer" : "Collapse Studio composer";
  const Chevron = collapsed ? ChevronRight : ChevronLeft;

  return (
    <div className="studio-composer-divider-track" data-collapsed={collapsed}>
      {!collapsed && (
        <div
          {...splitterProps}
          aria-controls="studio-composer-shell"
          className="studio-composer-divider"
        />
      )}
      <button
        type="button"
        className="studio-composer-divider-toggle"
        aria-label={label}
        aria-keyshortcuts="C"
        title={label}
        aria-expanded={!collapsed}
        aria-controls="studio-composer-shell"
        onPointerDown={(event) => {
          press.current = null;
          if (collapsed || event.button !== 0) return;
          press.current = {
            x: event.clientX,
            y: event.clientY,
            dragged: false,
          };
          splitterProps.onPointerDown(event);
        }}
        onPointerMove={(event) => {
          const start = press.current;
          if (!start || event.buttons !== 1) return;
          // Allow small pointer movement while pressing the toggle.
          if (Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) {
            start.dragged = true;
          }
          if (start.dragged) splitterProps.onPointerMove(event);
        }}
        onPointerUp={splitterProps.onPointerUp}
        onPointerCancel={splitterProps.onPointerCancel}
        onLostPointerCapture={splitterProps.onLostPointerCapture}
        onClick={(event) => {
          if (event.detail > 0 && press.current?.dragged) return;
          onToggle();
        }}
      >
        <Chevron className="size-[17px]" aria-hidden="true" />
      </button>
    </div>
  );
}
