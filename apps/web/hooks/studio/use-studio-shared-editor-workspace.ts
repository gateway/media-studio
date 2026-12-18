import { useState, type KeyboardEvent } from "react";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import { useStudioLayerImages } from "./use-studio-layer-images";
import { useStudioLayerSession, layerSessionKeyDown } from "./use-studio-layer-session";
import { useStudioLayerExport } from "./use-studio-layer-export";
import { useStudioImageEditorView } from "./use-studio-image-editor-view";
import { useStudioSharedEditor } from "./use-studio-shared-editor";
import { useStudioLayerReferenceApply, type SharedEditorReference } from "./use-studio-layer-reference-apply";
import { useStudioLayerPreview, guidanceRestriction } from "./use-studio-layer-guidance";
import type { StudioLayerComposerAction } from "./use-studio-layer-composer";
import type { StudioLayerResult } from "@/lib/studio-layer-results";
import type { StackLayer } from "@/lib/studio-layer-stack";
import { studioEditorPolicy } from "@/lib/studio-editor-policy";

export type SharedEditorProps = { group?: StudioLayerResult; sourceUrl: string | null; composer?: StudioLayerComposerAction; onClose: () => void; reference?: SharedEditorReference };
export type SharedEditorWorkspace = ReturnType<typeof useStudioSharedEditorWorkspace>;
function useEditorDocument({ group, reference }: SharedEditorProps) {
  const [starting] = useState(() => group ?? flatLayer(reference!));
  const session = useStudioLayerSession(starting, reference?.initial);
  const ui = useStudioSharedEditor(reference?.initial?.mode);
  const view = useStudioImageEditorView();
  return { session, ui, view };
}
function useEditorModel(reference: SharedEditorReference | undefined, composer: StudioLayerComposerAction | undefined) {
  const models = availableModels(reference, composer);
  const [localModel, setLocalModel] = useState(() => composer?.modelKey ?? models[0]?.key ?? "");
  const key = reference?.modelKey ?? galleryModelKey(localModel, models);
  const [initialKey] = useState(key);
  const policy = modelPolicy(reference, composer, key);
  const change = reference?.onModelChange ?? setLocalModel;
  const intake = selectedIntake(composer, key);
  return { models, key, change, policy, intake, dirty: key !== initialKey };
}
function modelPolicy(reference: SharedEditorReference | undefined, composer: StudioLayerComposerAction | undefined, key: string) {
  if (reference) return reference.policy;
  const model = composer?.models?.find((item) => item.key === key);
  return model ? studioEditorPolicy(model, "png") : composer?.guidancePolicy;
}
function selectedIntake(composer: StudioLayerComposerAction | undefined, key: string) {
  if (!composer?.models?.length) return composer;
  return { ...composer, ...composer.forModel?.(key), modelLabel: composer.models.find((model) => model.key === key)?.label, onStage: (reference: Parameters<StudioLayerComposerAction["onStage"]>[0], guidance?: boolean, prompt?: string) => composer.onStage(reference, guidance, prompt, key) };
}
function useEditorPrompt(reference: SharedEditorReference | undefined) {
  const [initial] = useState(reference?.prompt ?? "");
  const [value, change] = useState(initial);
  return { value, change, dirty: value !== initial };
}
export function useStudioSharedEditorWorkspace(props: SharedEditorProps) {
  const document = useEditorDocument(props);
  const { session, ui } = document;
  const loaded = useStudioLayerImages(session.initial, props.sourceUrl, props.reference?.source);
  const model = useEditorModel(props.reference, props.composer);
  const prompt = useEditorPrompt(props.reference);
  const operations = useEditorOperations(props, document, loaded, model, prompt);
  function chooseText() {
    const size = loaded.images?.values().next().value;
    if (size) session.addHeadline(size.width, size.height);
    ui.setTool("select"); session.setOriginal(false);
  }
  return { ...document, ...operations, props, loaded, model, prompt, chooseText };
}
function useEditorOperations(props: SharedEditorProps, document: ReturnType<typeof useEditorDocument>, loaded: ReturnType<typeof useStudioLayerImages>, model: ReturnType<typeof useEditorModel>, prompt: ReturnType<typeof useEditorPrompt>) {
  const { session, ui } = document;
  const { initial, layers } = session;
  const preview = useStudioLayerPreview(layers, loaded.images, ui.mode, model.policy);
  const apply = useStudioLayerReferenceApply(props.reference, layers, initial, loaded.images, ui.mode, prompt.value);
  const extraDirty = [guideKey(layers) !== guideKey(initial), prompt.dirty, model.dirty, props.reference?.referencesChanged].some(Boolean);
  const actions = useStudioLayerExport({ layers, initial, images: loaded.images, composer: model.intake, onClose: props.onClose, extraDirty,
    guidance: { mode: ui.mode, policy: model.policy }, prompt: prompt.value });
  const state = operationState(actions, apply, preview, props.reference);
  const disabled = !loaded.images || Boolean(loaded.error) || state.busy;
  const close = () => { if (!state.busy) actions.close(); };
  const dialog = useDialogFocus(close, state.suspended);
  return { preview, apply, actions, ...state, disabled, dialog, explanation: actions.guidanceRestriction || apply.restriction || guidanceRestriction(model.policy, ui.mode) };
}
function operationState(actions: ReturnType<typeof useStudioLayerExport>, apply: ReturnType<typeof useStudioLayerReferenceApply>, preview: ReturnType<typeof useStudioLayerPreview>, reference: SharedEditorReference | undefined) {
  return { busy: [actions.busy, apply.busy, preview.busy, reference?.stagingFiles].some(Boolean),
    suspended: [actions.confirmation, apply.confirming, preview.preview, reference?.suspended].some(Boolean) };
}
export function sharedEditorKeyDown(event: KeyboardEvent, edit: SharedEditorWorkspace) {
  if (edit.disabled || event.defaultPrevented || (event.target as HTMLElement).closest("input, textarea, select")) return;
  if (event.key === "Escape" && escapeEditorView(edit)) { event.preventDefault(); return; }
  if (focusShortcut(event)) { event.preventDefault(); edit.ui.toggleFocus(); }
  layerSessionKeyDown(event, edit.session);
}
function escapeEditorView({ session, ui }: SharedEditorWorkspace) {
  if (session.original) session.setOriginal(false);
  else if (ui.focus) ui.toggleFocus();
  else if (ui.tool !== "select") ui.setTool("select");
  else return false;
  return true;
}
function focusShortcut(event: KeyboardEvent) { return event.key.toLowerCase() === "f" && !event.metaKey && !event.ctrlKey; }
function flatLayer(reference: SharedEditorReference): StackLayer[] {
  return [{ id: reference.source.id, ordinal: 1, label: reference.source.label, originalPath: "", visible: true }];
}
function guideKey(layers: StackLayer[]) { return JSON.stringify(layers.map(({ id, guides }) => ({ id, guides }))); }

function availableModels(reference: SharedEditorReference | undefined, composer: StudioLayerComposerAction | undefined) { return reference?.models ?? composer?.models ?? []; }

function galleryModelKey(key: string, models: NonNullable<StudioLayerComposerAction["models"]>) {
  return models.some((model) => model.key === key) ? key : models[0]?.key ?? "";
}
