import {
  ArrowUpRight,
  Brush,
  Check,
  Circle,
  Eraser,
  Hand,
  Minus,
  MousePointer2,
  Pen,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import type { CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import type { EditorTool } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";

const modeTools = {
  mask: [
    { value: "brush", label: "Brush", icon: Brush },
    { value: "restore", label: "Restore", icon: Eraser },
  ],
  markup: [
    { value: "select", label: "Select", icon: MousePointer2 },
    { value: "pen", label: "Pen", icon: Pen },
    { value: "arrow", label: "Arrow", icon: ArrowUpRight },
    { value: "rectangle", label: "Rectangle", icon: Square },
    { value: "ellipse", label: "Ellipse", icon: Circle },
    { value: "text", label: "Text", icon: Type },
  ],
} as const;

export const guidanceColors = [
  { label: "Coral", value: "#ff7667" },
  { label: "Cream", value: "#fff4dc" },
  { label: "Blue", value: "#5a86fe" },
  { label: "Olive", value: "#b7c453" },
];

export function EditorTools({
  mode,
  tool,
  onTool,
}: {
  mode: GuidanceMode;
  tool: EditorTool;
  onTool: (tool: EditorTool) => void;
}) {
  return (
    <div
      className="studio-image-editor-tools"
      role="group"
      aria-label="Drawing tools"
    >
      {modeTools[mode].map(({ value, label, icon: Icon }) => (
        <Button
          appearance="admin"
          variant="ghost"
          key={value}
          aria-pressed={tool === value}
          onClick={() => onTool(value)}
        >
          <Icon aria-hidden="true" />
          {label}
        </Button>
      ))}
    </div>
  );
}

function EditorInk({
  color,
  onColor,
}: {
  color: string;
  onColor: (color: string) => void;
}) {
  return (
    <div
      className="studio-image-editor-colors"
      role="group"
      aria-label="Ink color"
    >
      {guidanceColors.map(({ label, value }) => (
        <button
          type="button"
          key={value}
          title={label}
          aria-label={label}
          aria-pressed={color === value}
          style={{ "--ink": value } as CSSProperties}
          onClick={() => onColor(value)}
        >
          {color === value && <Check aria-hidden="true" className="size-3.5" />}
        </button>
      ))}
    </div>
  );
}

export function EditorMarkSettings({
  mode,
  color,
  stroke,
  text,
  tool,
  onColor,
  onStroke,
  onText,
}: {
  mode: GuidanceMode;
  color: string;
  stroke: number;
  text: string;
  tool: EditorTool;
  onColor: (color: string) => void;
  onStroke: (stroke: number) => void;
  onText: (text: string) => void;
}) {
  const brush = mode === "mask";
  const label = brush ? "Brush size" : "Stroke width";
  return (
    <div className="studio-image-editor-settings">
      {brush || <EditorInk color={color} onColor={onColor} />}
      <label>
        {label}
        <input
          aria-label={label}
          type="range"
          min={brush ? 4 : 2}
          max={brush ? 256 : 32}
          value={stroke}
          onChange={(event) => onStroke(Number(event.currentTarget.value))}
        />
        <output>{stroke} px</output>
      </label>
      {tool === "text" && (
        <input
          type="text"
          className="admin-input"
          aria-label="Label text"
          placeholder="Label text (e.g. A)"
          maxLength={80}
          value={text}
          onChange={(event) => onText(event.currentTarget.value)}
        />
      )}
    </div>
  );
}

export function EditorHistoryActions({
  canUndo,
  canRedo,
  canClear,
  canDelete,
  onUndo,
  onRedo,
  onClear,
  onDelete,
}: {
  canUndo: boolean;
  canRedo: boolean;
  canClear: boolean;
  canDelete: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className="studio-image-editor-history"
      role="group"
      aria-label="Edit history"
    >
      <IconButton
        appearance="admin"
        icon={Undo2}
        aria-label="Undo"
        title="Undo"
        disabled={!canUndo}
        onClick={onUndo}
      />
      <IconButton
        appearance="admin"
        icon={Redo2}
        aria-label="Redo"
        title="Redo"
        disabled={!canRedo}
        onClick={onRedo}
      />
      <Button
        appearance="admin"
        variant="subtle"
        disabled={!canClear}
        onClick={onClear}
      >
        Clear
      </Button>
      {canDelete && (
        <IconButton
          appearance="admin"
          icon={Trash2}
          aria-label="Delete selected mark"
          title="Delete selected mark"
          onClick={onDelete}
        />
      )}
    </div>
  );
}

export function EditorViewActions({
  zoom,
  pan,
  onZoom,
  onFit,
  onPan,
  compact = false,
}: {
  compact?: boolean;
  zoom: number;
  pan: boolean;
  onZoom: (factor: number) => void;
  onFit: () => void;
  onPan: () => void;
}) {
  return (
    <div
      className="studio-image-editor-view"
      role="group"
      aria-label="Canvas view"
      data-compact={compact || undefined}
    >
      <IconButton
        appearance="admin"
        icon={Minus}
        aria-label="Zoom out"
        title="Zoom out"
        disabled={zoom <= 1}
        onClick={() => onZoom(0.8)}
      />
      <Button appearance="admin" variant="subtle" onClick={onFit}>
        Fit
      </Button>
      <IconButton
        appearance="admin"
        icon={Plus}
        aria-label="Zoom in"
        title="Zoom in"
        disabled={zoom >= 8}
        onClick={() => onZoom(1.25)}
      />
      {!compact && <IconButton
        appearance="admin"
        icon={Hand}
        aria-label="Pan"
        title="Pan"
        aria-pressed={pan}
        onClick={onPan}
      />}
      <output className={compact ? "sr-only" : undefined} aria-label="Zoom level">{Math.round(zoom * 100)}%</output>
    </div>
  );
}
