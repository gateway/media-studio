"use client";
import { guidanceStatus } from "@/hooks/studio/use-studio-layer-guidance";
import { Check } from "lucide-react";
import { useId } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { StudioLayerEditorCanvas } from "./studio-layer-editor-canvas";
import { StudioLayerSidebar } from "./studio-layer-sidebar";
import { StudioLayerTransformControls } from "./studio-layer-transform-controls";
import { LayerEditorActions, LayerEditorConfirmation } from "./studio-layer-editor-actions";
import { SharedEditorHeader, SharedEditorTools, SharedEditorContext } from "./studio-shared-editor-controls";
import { SharedEditorPreview } from "./studio-shared-editor-preview";
import { StudioImageTargetDialog } from "./studio-inspector-actions";
import { EditorViewActions, guidanceColors } from "./studio-image-editor-toolbar";
import { useStudioSharedEditorWorkspace, sharedEditorKeyDown, type SharedEditorProps, type SharedEditorWorkspace } from "@/hooks/studio/use-studio-shared-editor-workspace";

/** Both entry points own one document, view and command history until return. */
export default function StudioLayerEditor(props: SharedEditorProps) {
  const edit = useStudioSharedEditorWorkspace(props);
  return createPortal(<><EditorFrame edit={edit} /><EditorOverlays edit={edit} /></>, document.body);
}
function EditorFrame({ edit }: { edit: SharedEditorWorkspace }) {
  const titleId = useId();
  const { ui, session, dialog, busy, suspended, disabled, actions, model } = edit;
  return <div className="admin-theme-root studio-browser-theme studio-image-editor-backdrop studio-layer-editor-backdrop studio-shared-editor-backdrop" data-suspended={edit.props.reference?.suspended || undefined}>
    <div ref={dialog} role="dialog" aria-modal={!suspended || undefined} aria-labelledby={titleId} tabIndex={-1}
      className="studio-image-editor studio-layer-editor studio-shared-editor" data-compact={ui.compact || undefined} data-slim={ui.slim || undefined}
      data-focus={ui.focus || undefined} aria-busy={busy} inert={suspended} onKeyDown={(event) => sharedEditorKeyDown(event, edit)}>
      <SharedEditorHeader {...{ titleId, session }} focus={ui.focus} onFocus={ui.toggleFocus} onClose={actions.close} disabled={busy} sourceAvailable={Boolean(edit.loaded.source)}><EditorActions edit={edit} /></SharedEditorHeader>
      <SharedEditorTools tool={ui.tool} mode={ui.mode} compact={ui.slim} policy={model.policy} disabled={disabled} onCompact={() => ui.setSlim(!ui.slim)}
        onTool={(tool) => { ui.setTool(tool); session.setOriginal(false); }} onText={edit.chooseText} />
      <EditorCanvasWorkspace edit={edit} />
      <EditorSidebar edit={edit} />
      <EditorPrompt edit={edit} />
    </div>
  </div>;
}
function EditorCanvasWorkspace({ edit }: { edit: SharedEditorWorkspace }) {
  const { session, ui, view, loaded, disabled, busy } = edit;
  const { layers, selected, original } = session;
  const { images, source, error } = loaded;
  return <div className="studio-layer-workspace" inert={busy}>
    <SharedEditorContext session={session} tool={ui.tool} mode={ui.mode} stroke={ui.stroke} onStroke={ui.setStroke} onMode={ui.setMode} disabled={disabled} />
    <StudioLayerEditorCanvas {...{ layers, images, selected, original, source, error, view }} onSelect={session.select} editing={session}
      drawing={{ tool: ui.tool, mode: ui.mode, stroke: ui.stroke, color: guidanceColors[0].value,
        onCommit: (id, mode, mark) => { session.begin(); session.mark(id, mode, mark); session.commit(); } }} />
    <EditorView edit={edit} />
  </div>;
}
function EditorView({ edit }: { edit: SharedEditorWorkspace }) {
  const { ui, view } = edit;
  return <div className="studio-layer-view">
    <EditorViewActions compact zoom={view.view.zoom} pan={ui.tool === "pan"} onPan={() => ui.setTool(ui.tool === "pan" ? "select" : "pan")} onFit={view.fit} onZoom={view.zoom} />
  </div>;
}

function EditorSidebar({ edit }: { edit: SharedEditorWorkspace }) {
  const { session, ui, loaded, disabled } = edit;
  return <StudioLayerSidebar layers={session.layers} selected={session.selected} images={loaded.images} compact={ui.compact} announcement={session.announcement} disabled={disabled}
    onCompact={() => ui.setCompact(!ui.compact)} onSelect={(id) => { session.select(id); ui.setTool("select"); }} onMove={session.move} onToggle={session.toggle} onLock={session.lock}>
    <StudioLayerTransformControls session={session} disabled={disabled} />
    <Button appearance="admin" variant="ghost" disabled={disabled || session.original} onClick={session.reset}>Reset</Button>
    {edit.props.reference?.references}
  </StudioLayerSidebar>;
}
function EditorPrompt({ edit }: { edit: SharedEditorWorkspace }) {
  const id = useId();
  const { prompt, model, preview, disabled } = edit;
  return <div className="studio-shared-editor-prompt">
    {model.models.length ? <select className="admin-input studio-shared-editor-model" aria-label="Preview model" value={model.key} onChange={(event) => model.change(event.target.value)} disabled={edit.busy}>
      {model.models.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
    </select> : <span className="studio-shared-editor-model">{model.policy?.label ?? "Local image"}</span>}
    <label className="sr-only" htmlFor={id}>Edit instructions</label>
    <input id={id} className="admin-input studio-shared-editor-instructions" value={prompt.value} onChange={(event) => prompt.change(event.target.value)} placeholder="Describe the change to the selected object" />
    <Button appearance="admin" variant="primary" className="studio-shared-editor-preview-action" disabled={disabled} onClick={preview.open}>Preview edit</Button>
    <EditorStatus edit={edit} />
  </div>;
}
function EditorActions({ edit }: { edit: SharedEditorWorkspace }) {
  const { actions, disabled, session, props, apply, ui } = edit;
  return <LayerEditorActions {...{ actions, disabled }} original={session.original} layers={session.layers} composer={edit.model.intake}>
    {props.reference && <Button appearance="admin" variant="primary" aria-label={ui.mode === "mask" ? "Apply selection" : "Apply annotations"} title="Apply to reference" disabled={disabled || session.original || !apply.allowed} onClick={apply.apply}>
      <Check aria-hidden="true" /><span>{apply.busy ? "Applying…" : ui.mode === "mask" ? "Apply selection" : "Apply annotations"}</span>
    </Button>}
  </LayerEditorActions>;
}
function EditorOverlays({ edit }: { edit: SharedEditorWorkspace }) {
  const { actions, apply, preview, ui, model, explanation, prompt } = edit;
  return <>
    <LayerEditorConfirmation actions={actions} />
    {apply.confirming && <div className="studio-layer-confirmation"><StudioImageTargetDialog title="Replace this reference with your edit?"
      description="The clean composition becomes image 1. The original stays unchanged; supporting references, model, options and instructions stay in Composer. No generation starts." confirmLabel="Apply edited reference" onCancel={apply.cancel} onConfirm={apply.confirm} /></div>}
    {preview.preview && <SharedEditorPreview {...{ preview, explanation }} mode={ui.mode} label={model.policy?.label ?? "Local image"} prompt={prompt.value} />}
  </>;
}

function EditorStatus({ edit }: { edit: SharedEditorWorkspace }) {
  const error = [edit.actions.error, edit.preview.error, edit.apply.error, edit.loaded.error, edit.loaded.sourceError].find(Boolean);
  if (error) return <p className="studio-shared-editor-status" role="alert">{error}</p>;
  const note = criticalGuidanceNote(edit);
  return note ? <p className="studio-shared-editor-status" role="status" title={edit.explanation}>{note}</p> : null;
}
function criticalGuidanceNote(edit: SharedEditorWorkspace) {
  const constraint = edit.actions.guidanceRestriction || edit.apply.restriction;
  if (constraint) return constraint;
  if (!hasActiveGuide(edit)) return null;
  return guidanceStatus(edit.model.policy, edit.ui.mode);
}
function hasActiveGuide({ session, ui }: SharedEditorWorkspace) {
  const drawing = ["pen", "brush", "restore", "rectangle", "ellipse"].includes(ui.tool);
  return drawing || session.layers.some((layer) => layer.guides?.some((guide) => guide.mode === ui.mode));
}
