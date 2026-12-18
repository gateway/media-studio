import { Button } from "@/components/ui/button";
import {
  canTransformStackLayer,
  type StackLayer,
} from "@/lib/studio-layer-stack";
import type { useStudioLayerSession } from "@/hooks/studio/use-studio-layer-session";

export function StudioLayerTransformControls({
  session,
  disabled,
}: {
  session: ReturnType<typeof useStudioLayerSession>;
  disabled: boolean;
}) {
  const layer = session.layers.find((item) => item.id === session.selected);
  if (!layer)
    return <p className="studio-layer-transform-controls">Select a layer</p>;
  const t = layer.transform ?? { x: 0, y: 0, scale: 1 };
  const blocked =
    disabled || session.original || !canTransformStackLayer(layer);
  return (
    <div className="studio-layer-transform-controls">
      <label>
        Scale <output role="presentation">{Math.round(t.scale * 100)}%</output>
        <input
          aria-label="Layer scale"
          type="range"
          min="25"
          max="200"
          value={Math.round(t.scale * 100)}
          disabled={Boolean(blocked)}
          onPointerDown={session.begin}
          onPointerUp={session.commit}
          onPointerCancel={session.cancel}
          onLostPointerCapture={session.cancel}
          onBlur={session.commit}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              session.cancel();
            } else session.begin();
          }}
          onKeyUp={session.commit}
          onChange={(event) => {
            session.begin();
            session.transform(layer.id, {
              ...t,
              scale: Number(event.target.value) / 100,
            });
          }}
        />
      </label>
      <LayerAttribute label="Rotation" name="rotation" min={-180} max={180} value={t.rotation ?? 0} unit="°" {...{ layer, session }} disabled={blocked} />
      <LayerAttribute label="Opacity" name="opacity" min={0} max={100} value={Math.round((t.opacity ?? 1) * 100)} unit="%" {...{ layer, session }} disabled={blocked} />
      <LayerCoordinate name="x" {...{ layer, session }} disabled={blocked} />
      <LayerCoordinate name="y" {...{ layer, session }} disabled={blocked} />
      <LayerPositionControls {...{ layer, t, blocked, disabled, session }} />
    </div>
  );
}

function LayerPositionControls({
  layer,
  t,
  blocked,
  disabled,
  session,
}: {
  layer: StackLayer;
  t: NonNullable<StackLayer["transform"]>;
  blocked: boolean;
  disabled: boolean;
  session: ReturnType<typeof useStudioLayerSession>;
}) {
  const locked = layer.locked;
  return (
    <>
      <Button
        appearance="admin"
        variant="ghost"
        aria-pressed={Boolean(layer.locked)}
        disabled={disabled || session.original}
        onClick={() => session.lock(layer.id)}
      >
        {layer.locked ? "Unlock position" : "Lock position"}
      </Button>
      <Button
        appearance="admin"
        variant="ghost"
        disabled={Boolean(blocked)}
        onClick={() => {
          session.begin();
          session.transform(layer.id, { ...t, x: 0, y: 0 });
          session.commit();
        }}
      >
        Restore position
      </Button>
      <p>
        {locked
          ? "Position locked"
          : `X ${Math.round(t.x)} · Y ${Math.round(t.y)}`}
      </p>
      <p>Arrow keys move 1 px. Shift moves 10 px.</p>
    </>
  );
}

function LayerAttribute({ label, name, min, max, value, unit, layer, session, disabled }: {
  label: string; name: "rotation" | "opacity"; min: number; max: number; value: number; unit: string;
  layer: StackLayer; session: ReturnType<typeof useStudioLayerSession>; disabled: boolean;
}) {
  return <label>{label}<output role="presentation">{value}{unit}</output>
    <input aria-label={`Layer ${name}`} type="range" min={min} max={max} value={value} disabled={disabled}
      onPointerDown={session.begin} onPointerUp={session.commit} onPointerCancel={session.cancel} onBlur={session.commit} onKeyUp={session.commit}
      onKeyDown={(event) => { if (event.key === "Escape") { session.cancel(); event.preventDefault(); } else session.begin(); }}
      onChange={(event) => { session.begin(); session.transform(layer.id, { ...(layer.transform ?? { x: 0, y: 0, scale: 1 }), [name]: Number(event.target.value) / (name === "opacity" ? 100 : 1) }); }} />
  </label>;
}

function LayerCoordinate({ name, layer, session, disabled }: { name: "x" | "y"; layer: StackLayer; session: ReturnType<typeof useStudioLayerSession>; disabled: boolean }) {
  const t = layer.transform ?? { x: 0, y: 0, scale: 1 };
  return <label>{name.toUpperCase()}<input className="admin-input" aria-label={`Layer ${name} position`} type="number" value={Math.round(t[name])} disabled={disabled}
    onFocus={session.begin} onBlur={session.commit} onChange={(event) => { session.begin(); session.transform(layer.id, { ...t, [name]: Number(event.target.value) }); }}
    onKeyDown={(event) => { if (event.key === "Escape") { session.cancel(); event.preventDefault(); } }} /></label>;
}
