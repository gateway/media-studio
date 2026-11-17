"use client";

import { Image as ImageIcon, X } from "lucide-react";
import {
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { StudioImageEditorCanvas } from "@/components/studio/studio-image-editor-canvas";
import {
  EditorHistoryActions,
  EditorMarkSettings,
  EditorTools,
  EditorViewActions,
  guidanceColors,
} from "@/components/studio/studio-image-editor-toolbar";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import { useStudioImageEditorHistory } from "@/hooks/studio/use-studio-image-editor-history";
import {
  useStudioImageEditorSource,
  useStudioImageEditorView,
} from "@/hooks/studio/use-studio-image-editor-view";
import {
  exportGuidance,
  type EditorTool,
  type EditableImageGuidance,
  type ImageGuidance,
} from "@/lib/studio-image-editor-marks";
import type {
  GuidanceMode,
  ImageEditorSource,
} from "@/lib/studio-image-guidance";

const modeInfo = {
  mask: {
    label: "Select area",
    tool: "brush",
    apply: "Apply selection",
    stroke: 56,
  },
  markup: {
    label: "Annotate",
    tool: "pen",
    apply: "Apply annotations",
    stroke: 8,
  },
} as const;

type ImageEditorProps = {
  source: ImageEditorSource;
  initial: EditableImageGuidance | null;
  canMask: boolean;
  canMarkup: boolean;
  suspended: boolean;
  stagingFiles: boolean;
  references: ReactNode;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  onApply: (draft: ImageGuidance | null) => Promise<void>;
  onCancel: () => void;
};

function useEditorTools(initialMode: GuidanceMode) {
  const [mode, setMode] = useState(initialMode);
  const [tool, setTool] = useState<EditorTool>(modeInfo[initialMode].tool);
  const [text, setText] = useState("");
  const [color, setColor] = useState(guidanceColors[0].value);
  const [strokes, setStrokes] = useState({
    mask: modeInfo.mask.stroke as number,
    markup: modeInfo.markup.stroke as number,
  });
  function selectMode(next: GuidanceMode) {
    setMode(next);
    setTool(modeInfo[next].tool);
  }
  return {
    mode,
    selectMode,
    setTool,
    settings: { tool, color, stroke: strokes[mode], text },
    setColor,
    setText,
    setStroke: (width: number) =>
      setStrokes((previous) => ({ ...previous, [mode]: width })),
  };
}

function editorApplyLabel(empty: boolean, mode: GuidanceMode) {
  return empty
    ? mode === "mask"
      ? "Clear selection"
      : "Clear annotations"
    : modeInfo[mode].apply;
}

function useGuidanceExport(
  onApply: ImageEditorProps["onApply"],
  onCancel: ImageEditorProps["onCancel"],
) {
  const pending = useRef<symbol | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  function apply(
    image: HTMLImageElement,
    sourceId: string,
    mode: GuidanceMode,
    marks: ImageGuidance["marks"],
  ) {
    if (pending.current) return;
    const operation = Symbol();
    pending.current = operation;
    setExporting(true);
    setExportError("");
    const size = { width: image.naturalWidth, height: image.naturalHeight };
    Promise.resolve()
      .then(async () => {
        const png = marks.length
          ? await exportGuidance(mode, marks, size)
          : null;
        await onApply(png ? { sourceId, mode, marks, png } : null);
      })
      .catch((error: Error) => {
        if (pending.current === operation) setExportError(error.message);
      })
      .finally(() => {
        if (pending.current !== operation) return;
        pending.current = null;
        setExporting(false);
      });
  }
  function cancel() {
    if (!pending.current) onCancel();
  }
  return { apply, cancel, exporting, exportError };
}

function EditorModes({
  mode,
  canMask,
  canMarkup,
  onMode,
}: {
  mode: GuidanceMode;
  canMask: boolean;
  canMarkup: boolean;
  onMode: (mode: GuidanceMode) => void;
}) {
  return (
    <div
      className="studio-image-editor-modes"
      role="group"
      aria-label="Edit mode"
    >
      <Button
        appearance="admin"
        variant="ghost"
        aria-pressed={mode === "mask"}
        disabled={!canMask}
        title={canMask ? undefined : "Select Image output to paint a selection"}
        onClick={() => onMode("mask")}
      >
        Select area
      </Button>
      <Button
        appearance="admin"
        variant="ghost"
        aria-pressed={mode === "markup"}
        disabled={!canMarkup}
        onClick={() => onMode("markup")}
      >
        Annotate
      </Button>
    </div>
  );
}

function handleEditorShortcuts(
  event: KeyboardEvent,
  actions: { remove: () => void; undo?: () => void; redo?: () => void },
) {
  if ((event.target as HTMLElement).closest("input, textarea")) return;
  if (["Delete", "Backspace"].includes(event.key)) {
    event.preventDefault();
    actions.remove();
  }
  if (
    event.key.toLowerCase() === "z" &&
    [event.ctrlKey, event.metaKey].some(Boolean)
  ) {
    event.preventDefault();
    if (event.shiftKey) actions.redo?.();
    else actions.undo?.();
  }
}

export default function StudioImageEditorDialog({
  source,
  initial,
  canMask,
  canMarkup,
  suspended,
  stagingFiles,
  references,
  prompt,
  onPromptChange,
  onApply,
  onCancel,
}: ImageEditorProps) {
  const titleId = useId();
  const workspace = useEditorWorkspace(source, initial, canMask, canMarkup);
  const {
    image,
    tools: { mode },
    history,
    shortcuts,
  } = workspace;
  const exportActions = useGuidanceExport(onApply, onCancel);
  const { cancel } = exportActions;
  const dialogRef = useDialogFocus(cancel, suspended);

  return createPortal(
    <div
      className="admin-theme-root studio-browser-theme studio-image-editor-backdrop"
      data-suspended={suspended || undefined}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal={!suspended || undefined}
        aria-labelledby={titleId}
        inert={suspended || undefined}
        tabIndex={-1}
        className="studio-image-editor"
        onKeyDown={(event) => handleEditorShortcuts(event, shortcuts)}
      >
        <header className="studio-image-editor-header">
          <ImageIcon aria-hidden="true" />
          <div>
            <h2 id={titleId}>Edit image</h2>
            <p>Original image preserved</p>
          </div>
          <IconButton
            icon={X}
            appearance="admin"
            quiet
            aria-label="Close image editor"
            disabled={exportActions.exporting}
            onClick={cancel}
          />
        </header>
        <EditorWorkspace {...workspace} {...{ canMask, canMarkup }} />
        <aside className="studio-image-editor-sidebar">
          {references}
          <label className="studio-image-editor-prompt">
            Edit instructions
            <textarea
              className="admin-textarea"
              value={prompt}
              onChange={(event) => onPromptChange(event.currentTarget.value)}
              placeholder={mode === "mask"
                ? "Name the selected object, its location, and what to keep."
                : "Describe the changes to image 1."}
            />
            {mode === "mask" && (
              <span className="studio-guidance-submit-note">
                Studio adds instructions for the selected area when generating.
              </span>
            )}
          </label>
        </aside>
        <EditorFooter
          {...exportActions}
          {...{
            source,
            mode,
            image,
            marks: history.marks,
            stagingFiles,
            initial,
            canMask,
            canMarkup,
          }}
        />
      </div>
    </div>,
    document.body,
  );
}

function canApplyGuidance(
  imageReady: boolean,
  ready: boolean,
  isEmpty: boolean,
  canClear: boolean,
  allowed: boolean,
) {
  return imageReady && ready && (!isEmpty || canClear) && allowed;
}

function editorStatus(error: string, stagingFiles: boolean) {
  if (error) return error;
  if (stagingFiles) return "Adding reference…";
  return "Apply saves this draft. You can reopen or download it from image 1.";
}

function EditorFooter({
  source,
  mode,
  image,
  marks,
  apply,
  cancel,
  exportError,
  exporting,
  stagingFiles,
  initial,
  canMask,
  canMarkup,
}: Pick<
  ImageEditorProps,
  "source" | "initial" | "stagingFiles" | "canMask" | "canMarkup"
> &
  ReturnType<typeof useGuidanceExport> & {
    mode: GuidanceMode;
    image: HTMLImageElement | null;
    marks: ImageGuidance["marks"];
  }) {
  const available = mode === "mask" ? canMask : canMarkup;
  const canClearApplied = initial?.mode === mode;
  const empty = marks.length === 0;
  const canApply = canApplyGuidance(
    Boolean(image),
    ![exporting, stagingFiles].some(Boolean),
    empty,
    canClearApplied,
    available,
  );
  return (
    <footer className="studio-image-editor-footer">
      <p role={exportError ? "alert" : undefined}>
        {editorStatus(exportError, stagingFiles)}
      </p>
      <Button
        appearance="admin"
        variant="subtle"
        onClick={cancel}
        disabled={exporting}
      >
        Cancel
      </Button>
      <Button
        appearance="admin"
        variant="primary"
        disabled={!canApply}
        onClick={() => image && apply(image, source.id, mode, marks)}
      >
        {exporting ? "Saving…" : editorApplyLabel(empty, mode)}
      </Button>
    </footer>
  );
}

function initialMode(
  initial: EditableImageGuidance | null,
  canMask: boolean,
  canMarkup: boolean,
) {
  if (canMarkup && initial?.mode === "markup") return "markup";
  return canMask ? "mask" : "markup";
}

function useEditorWorkspace(
  source: ImageEditorSource,
  initial: EditableImageGuidance | null,
  canMask: boolean,
  canMarkup: boolean,
) {
  const { image, loadError } = useStudioImageEditorSource(source);
  const tools = useEditorTools(initialMode(initial, canMask, canMarkup));
  const { mode } = tools;
  const history = useStudioImageEditorHistory(initial, mode);
  const view = useStudioImageEditorView();
  const [selected, setSelected] = useState<string | null>(null);
  const selection = history.marks.find(({ id }) => id === selected)?.id ?? null;
  const removeSelected = () => {
    if (!selection) return;
    history.commit(history.marks.filter(({ id }) => id !== selection));
    setSelected(null);
  };
  const undo = history.canUndo ? history.undo : undefined;
  const redo = history.canRedo ? history.redo : undefined;

  return {
    image,
    loadError,
    tools,
    history,
    view,
    selection,
    setSelected,
    shortcuts: { remove: removeSelected, undo, redo },
  };
}

function EditorWorkspace({
  tools,
  history,
  image,
  loadError,
  view,
  selection,
  setSelected,
  shortcuts,
  canMask,
  canMarkup,
}: ReturnType<typeof useEditorWorkspace> &
  Pick<ImageEditorProps, "canMask" | "canMarkup">) {
  const { mode, selectMode, setTool, settings, setColor, setText, setStroke } =
    tools;
  return (
    <div className="studio-image-editor-workspace">
      <EditorModes
        mode={mode}
        {...{ canMask, canMarkup }}
        onMode={(next) => {
          selectMode(next);
          setSelected(null);
        }}
      />
      <EditorTools mode={mode} tool={settings.tool} onTool={setTool} />
      <div className="studio-image-editor-options">
        <EditorMarkSettings
          mode={mode}
          {...settings}
          onColor={setColor}
          onText={setText}
          onStroke={setStroke}
        />
        <EditorHistoryActions
          canUndo={history.canUndo}
          canRedo={history.canRedo}
          canClear={history.marks.length > 0}
          canDelete={Boolean(selection)}
          onUndo={history.undo}
          onRedo={history.redo}
          onClear={() => history.commit([])}
          onDelete={shortcuts.remove}
        />
      </div>
      <StudioImageEditorCanvas
        {...{ mode, image, loadError, selection, settings, view }}
        marks={history.marks}
        onSelect={setSelected}
        onCommit={(mark) => history.commit([...history.marks, mark])}
      />
      <EditorViewActions
        zoom={view.view.zoom}
        pan={settings.tool === "pan"}
        onPan={() =>
          setTool(settings.tool === "pan" ? modeInfo[mode].tool : "pan")
        }
        onFit={view.fit}
        onZoom={view.zoom}
      />
    </div>
  );
}
