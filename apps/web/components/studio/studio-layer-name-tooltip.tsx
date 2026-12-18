import { useEffect, useId, useState, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";

/** Escape the scrolling stack so full names remain readable on its first/last row. */
export function useLayerNameTooltip(label: string) {
  const descriptionId = useId();
  const [anchor, setAnchor] = useState<{ left: number; top: number } | null>(
    null,
  );
  useEffect(() => {
    if (!anchor) return;
    const hide = () => setAnchor(null);
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    return () => {
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("resize", hide);
    };
  }, [anchor]);
  function show(event: SyntheticEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    setAnchor({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)),
      top: Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - 320)),
    });
  }
  const hide = () => setAnchor(null);
  const tooltip = anchor
    ? createPortal(
        <div
          className="admin-theme-root studio-browser-theme studio-layer-name-tooltip"
          style={anchor}
        >
          <span className="control-tooltip" role="tooltip" id={descriptionId}>{label}</span>
        </div>,
        document.body,
      )
    : null;
  return {
    descriptionId: anchor ? descriptionId : undefined,
    tooltip,
    hide,
    handlers: {
      onMouseEnter: show,
      onMouseLeave: hide,
      onFocus: show,
      onBlur: hide,
    },
  };
}
