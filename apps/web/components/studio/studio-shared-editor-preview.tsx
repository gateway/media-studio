import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import type { GuidanceMode } from "@/lib/studio-image-guidance";
import type { useStudioLayerPreview } from "@/hooks/studio/use-studio-layer-guidance";
export function SharedEditorPreview({ preview, mode, label, explanation, prompt }: {
  preview: ReturnType<typeof useStudioLayerPreview>; mode: GuidanceMode; label: string; explanation: string; prompt: string;
}) {
  const dialog = useDialogFocus(preview.close);
  return <div className="studio-layer-confirmation studio-shared-editor-preview-backdrop">
    <div ref={dialog} className="studio-shared-editor-preview" role="dialog" aria-modal="true" aria-label="Edit preview" tabIndex={-1}>
      <h2>{label} · Edit preview</h2><p>{explanation} No request will be sent.</p>
      <div className="studio-shared-editor-preview-images">
        <figure><img src={preview.preview!.clean} alt="Clean composition" data-guidance-alpha /><figcaption>Clean image · no guides or handles</figcaption></figure>
        <figure><img src={preview.preview!.guide} alt={mode === "mask" ? "Edit mask" : "Annotated copy"} data-guidance-alpha /><figcaption>{mode === "mask" ? "Edit mask" : "Marked copy · guidance only"}</figcaption></figure>
      </div><h3>Edit instructions</h3><p className="studio-shared-editor-preview-prompt">{prompt || "No edit instructions yet."}</p><Button appearance="admin" variant="primary" onClick={preview.close}>Back to edit</Button>
    </div>
  </div>;
}
