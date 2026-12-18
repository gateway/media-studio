import {
  ArrowDown,
  ArrowUp,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  EyeOff,
  GripVertical,
  Lock,
  LockOpen,
  Type,
} from "lucide-react";
import { useId, type ReactNode } from "react";
import { useLayerNameTooltip } from "@/components/studio/studio-layer-name-tooltip";
import { IconButton } from "@/components/ui/icon-button";
import { Button } from "@/components/ui/button";
import { useStudioLayerSort } from "@/hooks/studio/use-studio-layer-sort";
import type { LoadedLayerStack } from "@/hooks/studio/use-studio-layer-images";
import { layerDisplayName } from "@/lib/studio-layer-stack";
import type { StackLayer } from "@/lib/studio-layer-stack";

export function StudioLayerSidebar({
  layers,
  selected,
  images,
  compact,
  disabled,
  onCompact,
  onSelect,
  onToggle,
  onMove,
  onLock,
  announcement,
  children,
}: {
  children?: ReactNode;
  layers: StackLayer[];
  selected: string | null;
  images: LoadedLayerStack | null;
  compact: boolean;
  disabled: boolean;
  onCompact: () => void;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onMove: (id: string, position: number) => void;
  onLock?: (id: string) => void;
  announcement: string;
}) {
  const stackId = useId();
  const sort = useStudioLayerSort(moveAndFocus);
  function moveAndFocus(id: string, position: number) {
    onMove(id, position);
    const row = Array.from(sort.stack.current!.children).find(
      (item) => (item as HTMLElement).dataset.layerId === id,
    );
    row?.querySelector<HTMLButtonElement>(".studio-layer-pick")?.focus();
  }
  const index = layers.findIndex((layer) => layer.id === selected);
  return (
    <aside
      className="studio-layer-sidebar studio-image-editor-sidebar"
      aria-label="Layers"
    >
      <div className="studio-layer-sidebar-heading">
        <h3>
          Layers <span>{layers.length}</span>
        </h3>
        <IconButton
          icon={ArrowUp}
          appearance="admin"
          quiet
          aria-label="Move layer forward"
          disabled={disabled || index <= 0}
          onClick={() => selected && moveAndFocus(selected, index - 1)}
        />
        <IconButton
          icon={ArrowDown}
          appearance="admin"
          quiet
          aria-label="Move layer backward"
          disabled={disabled || index < 0 || index === layers.length - 1}
          onClick={() => selected && moveAndFocus(selected, index + 1)}
        />
        <IconButton
          icon={compact ? ChevronsLeft : ChevronsRight}
          appearance="admin"
          quiet
          className="studio-layer-fold"
          aria-label={compact ? "Expand layers" : "Collapse layers"}
          aria-expanded={!compact}
          aria-controls={stackId}
          onClick={onCompact}
        />
      </div>
      <ol
        id={stackId}
        ref={sort.stack}
        className="studio-layer-stack"
        aria-label="Layers, front to back"
        onKeyDown={(event) => {
          if (event.key === "Escape" && sort.cue) {
            event.preventDefault();
            sort.cancel();
            return;
          }
          if (
            !event.altKey ||
            !["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(
              event.key,
            ) ||
            disabled
          )
            return;
          const row = (event.target as HTMLElement).closest<HTMLElement>(
            "[data-layer-id]",
          );
          if (!row) return;
          event.preventDefault();
          event.stopPropagation();
          const id = row.dataset.layerId!;
          moveAndFocus(
            id,
            layers.findIndex((layer) => layer.id === id) +
              (["ArrowUp", "ArrowLeft"].includes(event.key) ? -1 : 1),
          );
        }}
      >
        {layers.map((layer, position) => {
          const from = layers.findIndex((item) => item.id === sort.cue?.id);
          const insertion =
            sort.cue?.to === position && from !== position
              ? from > position
                ? "before"
                : "after"
              : undefined;
          return (
            <LayerRow
              key={layer.id}
              {...{
                layer,
                position,
                sort,
                insertion,
                compact,
                disabled,
                onSelect,
                onToggle,
                onLock,
              }}
              selected={layer.id === selected}
              thumbnail={images?.get(layer.id)?.thumbnail}
            />
          );
        })}
      </ol>
      {children}
      <p className="studio-layer-help">
        Top layer appears in front. Drag rows or use Alt + arrow keys to
        reorder.
      </p>
      <p className="sr-only" role="status" aria-label="Layer order" aria-live="polite">
        {announcement}
      </p>
    </aside>
  );
}

type SortControls = ReturnType<typeof useStudioLayerSort>;
function LayerRow({
  layer,
  position,
  sort,
  insertion,
  compact,
  disabled,
  onSelect,
  onToggle,
  onLock,
  selected,
  thumbnail,
}: {
  layer: StackLayer;
  position: number;
  sort: SortControls;
  insertion: string | undefined;
  compact: boolean;
  disabled: boolean;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
  onLock?: (id: string) => void;
  selected: boolean;
  thumbnail: string | undefined;
}) {
  const nameTooltip = useLayerNameTooltip(layer.label);
  return (
    <li
      data-layer-id={layer.id}
      data-selected={selected || undefined}
      data-hidden={!layer.visible || undefined}
      data-insertion={insertion}
      className="studio-layer-row"
      {...sort.handlers}
    >
      <IconButton
        icon={GripVertical}
        appearance="admin"
        quiet
        className="studio-layer-grip"
        aria-label={`Reorder ${layer.label}`}
        disabled={disabled}
        title="Drag to reorder, or use Alt + arrow keys"
        onPointerDown={(event) => sort.start(event, layer.id, position)}
      />
      <Button
        appearance="admin"
        variant="ghost"
        className="studio-layer-pick"
        {...nameTooltip.handlers}
        aria-label={layer.label}
        aria-describedby={nameTooltip.descriptionId}
        aria-pressed={selected}
        disabled={disabled}
        onPointerDown={(event) => {
          nameTooltip.hide();
          if (event.pointerType === "touch" && !compact) return;
          sort.start(event, layer.id, position);
        }}
        onClick={(event) => {
          if (event.detail === 0 || !sort.moved.current) onSelect(layer.id);
          sort.moved.current = false;
        }}
      >
        <span className="studio-layer-thumbnail" data-guidance-alpha>
          {layer.headline ? <Type aria-hidden="true" /> : <LayerThumbnail src={thumbnail} />}
        </span>
        <span className="studio-layer-name">{layerDisplayName(layer.label)}</span>
        {nameTooltip.tooltip}
      </Button>
      {onLock && <LayerLock {...{ layer, disabled, onLock }} />}
      <IconButton
        icon={layer.visible ? Eye : EyeOff}
        appearance="admin"
        quiet
        className="studio-layer-eye"
        aria-label={`${layer.visible ? "Hide" : "Show"} ${layer.label}`}
        aria-pressed={layer.visible}
        disabled={disabled}
        onClick={() => onToggle(layer.id)}
      />
    </li>
  );
}

function LayerThumbnail({ src }: { src: string | undefined }) {
  return src ? <img src={src} alt="" draggable={false} /> : null;
}

function LayerLock({ layer, disabled, onLock }: { layer: StackLayer; disabled: boolean; onLock: (id: string) => void }) {
  return <IconButton icon={layer.locked ? Lock : LockOpen} appearance="admin" quiet className="studio-layer-lock"
    aria-label={`${layer.locked ? "Unlock" : "Lock"} ${layer.label}`} disabled={disabled} onClick={() => onLock(layer.id)} />;
}
