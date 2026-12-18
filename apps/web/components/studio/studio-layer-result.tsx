import { Button, buttonClassName } from "@/components/ui/button";
import { mediaDownloadUrl } from "@/lib/studio-media-urls";
import { studioLayerResult, type StudioLayerUsage } from "@/lib/studio-layer-results";
import type { MediaAsset } from "@/lib/types";

export function StudioLayerResultDetails({ asset, onOpenEditor }: { asset: MediaAsset; onOpenEditor?: () => void }) {
  const group = studioLayerResult(asset);
  if (!group) return null;
  return (
    <section className="studio-media-inspector-info mb-4" aria-label="Layer set" data-layer-group-id={group.id}>
      <h3 className="studio-media-inspector-section-heading">Layers</h3>
      <p role="status" className="text-sm text-[var(--text-muted)]">
        {group.complete ? `${group.slots.length} layers saved together.` : "Layer set incomplete. Editing is unavailable. Available files can still be downloaded."}
      </p>
      {group.complete && onOpenEditor ? <Button appearance="admin" variant="subtle" onClick={onOpenEditor}>Edit layers</Button> : null}
      <StudioLayerUsageDetails usage={group.usage} />
      {!group.slots.length ? <p>This older result has no saved layer set information.</p> : null}
      {group.issues.map((issue, index) => <p key={index}>{issue}</p>)}
      <ol>
        {group.slots.map((slot) => {
          const download = slot.originalPath ? mediaDownloadUrl({ asset_id: slot.assetId ?? "", created_at: asset.created_at, hero_original_path: slot.originalPath }) : null;
          return (
            <li key={slot.ordinal} className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="min-w-0 [overflow-wrap:anywhere]">{slot.label}</span>
              {download ? <> <a href={download} download className={buttonClassName({ appearance: "admin", variant: "ghost", size: "inline" })} aria-label={`Download ${slot.label}`}>Download</a></> : <span> — Unavailable</span>}
              {slot.assetId && slot.status !== "available" ? <span> — Cannot align this layer</span> : null}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function StudioLayerUsageDetails({ usage }: { usage: StudioLayerUsage | null }) {
  if (!usage) return null;
  return <div className="text-sm text-[var(--text-muted)]">
    <p>{usage.returnedImages} layers returned. Estimated up to {usage.estimatedImages}.</p>
    {usage.estimatedCredits != null ? <p>Estimated cost: {usage.estimatedCredits} credits.</p> : null}
    <p>{usage.reportedCredits != null ? `Reported cost: ${usage.reportedCredits} credits.` : "Final cost unavailable."}</p>
  </div>;
}
