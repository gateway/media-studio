import type { ReactNode } from "react";
import { ArrowRight, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StudioImageTargetDialog } from "./studio-inspector-actions";
import type { useStudioLayerExport } from "@/hooks/studio/use-studio-layer-export";
import type { StudioLayerComposerAction } from "@/hooks/studio/use-studio-layer-composer";
import type { StackLayer } from "@/lib/studio-layer-stack";

type Actions = ReturnType<typeof useStudioLayerExport>;
function saveLabel(actions: Actions) {
  if (actions.busy === "save") return "Saving…";
  return actions.saved ? "Copy saved" : "Save copy";
}

export function LayerEditorActions({
  actions,
  disabled,
  original,
  layers,
  composer,
  children,
}: {
  children?: ReactNode;
  actions: Actions;
  disabled: boolean;
  original: boolean;
  layers: StackLayer[];
  composer?: StudioLayerComposerAction;
}) {
  const canExport = canExportLayout(disabled, original, layers);
  const canUseComposer = canExport && composerAvailable(composer) && !actions.guidanceRestriction;
  return (
    <div className="studio-shared-editor-actions" role="group" aria-label="Image actions">
      <Button
        appearance="admin"
        variant="subtle"
        onClick={actions.save}
        aria-label={saveLabel(actions)}
        title="Save copy"
        disabled={!canExport || actions.saved}
      >
        <Copy aria-hidden="true" />
        <span>{saveLabel(actions)}</span>
      </Button>
      {children ?? <Button
        appearance="admin"
        variant="primary"
        onClick={actions.useInComposer}
        aria-label="Use in Composer"
        title={composerActionReason(actions, composer)}
        disabled={!canUseComposer}
      >
        <span>{actions.busy === "composer" ? "Opening…" : "Use in Composer"}</span>
        <ArrowRight aria-hidden="true" />
      </Button>}
    </div>
  );
}

export function LayerEditorConfirmation({ actions }: { actions: Actions }) {
  if (!actions.confirmation) return null;
  const closing = actions.confirmation === "close";
  return (
    <div className="studio-layer-confirmation">
      <StudioImageTargetDialog
        title={closing ? "Discard image edits?" : "Replace Composer draft?"}
        description={
          closing
            ? "Your latest local edits or guidance have not been applied. Save copy keeps only the clean composition. Discard loses unsaved edits and guides; your originals stay unchanged."
            : `Your current prompt, references and options will be replaced. This layout opens as image 1 in ${actions.composerLabel}. Add instructions and choose Generate when ready. A new image may change details.`
        }
        confirmLabel={closing ? "Discard changes" : "Use in Composer"}
        onCancel={actions.cancel}
        onConfirm={actions.confirm}
      />
    </div>
  );
}

function canExportLayout(
  disabled: boolean,
  original: boolean,
  layers: StackLayer[],
) {
  return !disabled && !original && layers.some((layer) => layer.visible);
}
function composerAvailable(composer?: StudioLayerComposerAction) {
  return Boolean(composer && !composer.unavailableReason);
}

function composerActionReason(actions: Actions, composer?: StudioLayerComposerAction) {
  return actions.guidanceRestriction ?? composer?.unavailableReason ?? undefined;
}
