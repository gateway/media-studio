import { ArrowLeft, Brush, ChevronsLeft, ChevronsRight, Columns2, Eraser, Hand, Maximize, Minimize, MousePointer2, Redo2, Scan, Type, Undo2, Square, Circle, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import type { EditorTool } from "@/lib/studio-image-editor-marks";
import type { GuidanceMode } from "@/lib/studio-image-guidance";
import type { useStudioLayerSession } from "@/hooks/studio/use-studio-layer-session";
import type { EditorGuidancePolicy } from "@/hooks/studio/use-studio-layer-guidance";

type Session = ReturnType<typeof useStudioLayerSession>;
export function SharedEditorHeader({ titleId, session, focus, onFocus, onClose, disabled, sourceAvailable, children }: {
  children?: ReactNode; titleId: string; session: Session; focus: boolean; onFocus: () => void; onClose: () => void; disabled: boolean; sourceAvailable: boolean;
}) {
  return <header className="studio-image-editor-header">
    <Button appearance="admin" variant="ghost" onClick={onClose} disabled={disabled} aria-label="Back to Studio"><ArrowLeft aria-hidden="true" /><span>Back to Studio</span></Button>
    <div className="studio-shared-editor-title"><h2 id={titleId}>Edit image</h2><p className="sr-only">Original image preserved</p></div>
    <IconButton icon={Undo2} appearance="admin" quiet aria-label="Undo" disabled={disabled || !session.canUndo} onClick={session.undo} />
    <IconButton icon={Redo2} appearance="admin" quiet aria-label="Redo" disabled={disabled || !session.canRedo} onClick={session.redo} />
    <Button appearance="admin" variant="ghost" aria-label="Original" aria-pressed={session.original} disabled={!sourceAvailable}
      onClick={() => session.setOriginal(!session.original)}><Columns2 aria-hidden="true" /><span>Original</span></Button>
    <Button appearance="admin" variant="ghost" aria-label={focus ? "Exit focus" : "Focus"} aria-pressed={focus} onClick={onFocus}>
      {focus ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}<span>{focus ? "Exit focus" : "Focus"}</span></Button>
    {children}
  </header>;
}
const localTools = [
  { tool: "select", label: "Move", icon: MousePointer2 },
  { tool: "pen", label: "Brush", icon: Brush },
  { tool: "restore", label: "Erase", icon: Eraser },
  { tool: "brush", label: "Mask", icon: Scan },
  { tool: "text", label: "Text", icon: Type },
  { tool: "pan", label: "Pan", icon: Hand },
] as const;
export function SharedEditorTools({ tool, mode, compact, policy, disabled, onCompact, onTool, onText }: {
  tool: EditorTool; mode: GuidanceMode; compact: boolean; policy?: EditorGuidancePolicy; disabled: boolean;
  onCompact: () => void; onTool: (tool: EditorTool) => void; onText: () => void;
}) {
  return <nav className="studio-image-editor-tools studio-shared-editor-tools" aria-label="Image tools">
    <IconButton icon={compact ? ChevronsRight : ChevronsLeft} appearance="admin" quiet aria-label={compact ? "Expand tools" : "Collapse tools"} aria-expanded={!compact} onClick={onCompact} />
    {localTools.map(({ tool: value, label, icon: Icon }) => <Button appearance="admin" variant="ghost" key={value} aria-label={label} title={label} disabled={disabled}
      aria-pressed={tool === value && value !== "text"} onClick={() => value === "text" ? onText() : onTool(value)}><Icon aria-hidden="true" /><span>{label}</span></Button>)}
    {policy?.selector && <div role="group" aria-label="Cutout selectors">
      <Button appearance="admin" variant="ghost" aria-label="Rectangle" title="Cutout rectangle selector" aria-pressed={tool === "rectangle"} onClick={() => onTool("rectangle")}><Square aria-hidden="true" /><span>Rectangle</span></Button>
      <Button appearance="admin" variant="ghost" aria-label="Ellipse" title="Cutout circle selector" aria-pressed={tool === "ellipse"} onClick={() => onTool("ellipse")}><Circle aria-hidden="true" /><span>Ellipse</span></Button>
    </div>}
    <span className="sr-only">Active guide: {mode === "mask" ? "Mask" : "Markup"}</span>
  </nav>;
}
type ContextProps = { session: Session; tool: EditorTool; mode: GuidanceMode; stroke: number; onStroke: (value: number) => void; onMode: (mode: GuidanceMode) => void; disabled: boolean };
export function SharedEditorContext(props: ContextProps) {
  const { session, tool } = props;
  const layer = session.layers.find((item) => item.id === session.selected);
  const blocked = props.disabled || session.original || contextBlocked(layer);
  if (layer?.headline && tool === "select") return <HeadlineControls session={session} disabled={blocked} />;
  if (!["pen", "brush", "restore", "rectangle", "ellipse"].includes(tool)) return null;
  return <div className="studio-image-editor-options studio-shared-editor-context" role="group" aria-label={guidanceTargetName(layer)}>
    <DrawingContext {...props} blocked={blocked} />
  </div>;
}

function contextBlocked(layer: Session["layers"][number] | undefined) { return !layer || !layer.visible || Boolean(layer.locked); }
function DrawingContext({ session, tool, mode, stroke, onStroke, onMode, blocked }: ContextProps & { blocked: boolean }) {
  const layer = session.layers.find((item) => item.id === session.selected);
  if (!["pen", "brush", "restore", "rectangle", "ellipse"].includes(tool)) return null;
  return <>
    <select className="admin-input" aria-label="Active guide" value={mode} onChange={(event) => onMode(event.target.value as GuidanceMode)}><option value="mask">Mask</option><option value="markup">Markup</option></select>
    <label>Size<input aria-label="Brush size" type="range" min="2" max="256" value={stroke} onChange={(event) => onStroke(Number(event.target.value))} /><output>{stroke} px</output></label>
    <Button appearance="admin" variant="ghost" disabled={blocked} onClick={() => layer && session.clearGuide(layer.id, mode)}>Clear</Button>
    {blocked && <span className="sr-only">Show and unlock the active object to draw.</span>}
  </>;
}
function HeadlineControls({ session, disabled }: { session: Session; disabled: boolean }) {
  const layer = session.layers.find((item) => item.id === session.selected)!;
  return <div className="studio-image-editor-options studio-shared-editor-context" role="group" aria-label="Headline controls">
    <label><span className="sr-only">Headline</span><input className="admin-input" aria-label="Headline wording" maxLength={160} value={layer.headline!.text} disabled={disabled}
      onFocus={session.begin} onChange={(event) => { session.begin(); session.updateHeadline(layer.id, { text: event.target.value }); }} onBlur={session.commit}
      onKeyDown={(event) => { if (event.key === "Escape") { session.cancel(); event.preventDefault(); } }} /></label>
    <input aria-label="Headline color" type="color" value={layer.headline!.color} disabled={disabled} onPointerDown={session.begin}
      onChange={(event) => { session.begin(); session.updateHeadline(layer.id, { color: event.target.value }); }} onBlur={session.commit} onPointerUp={session.commit} />
    <IconButton appearance="admin" icon={Trash2} aria-label="Remove headline" disabled={disabled} onClick={session.removeHeadline} />
  </div>;
}

function guidanceTargetName(layer: Session["layers"][number] | undefined) { return `Guidance for ${layer?.label ?? "the selected object"}`; }
