"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Check, ChevronDown, ChevronUp, type LucideIcon } from "lucide-react";

import { pickerMenuHeightCap } from "@/lib/media-studio-helpers";
import { cn } from "@/lib/utils";

export type PillSelectChoice = {
  value: string;
  label: string;
  groupLabel?: string;
  groupOrder?: number;
};

export function pillSelectButtonClassName(appearance: "admin" | "studio") {
  return appearance === "admin"
    ? "admin-form-control admin-select-trigger"
    : "flex h-[41px] w-full items-center gap-2.5 rounded-[calc(var(--radius-control)-2px)] border border-[var(--action-subtle-border)] bg-[var(--action-subtle-surface)] px-3 text-left text-[0.74rem] font-semibold tracking-[0.01em] text-[var(--action-subtle-text-hover)] transition hover:border-[var(--action-warning-border)]";
}

function pillSelectMenuClassName(appearance: "admin" | "studio") {
  return appearance === "admin"
    ? "admin-select-menu scrollbar-none"
    : "scrollbar-none absolute left-0 z-30 min-w-full w-max max-w-[28rem] overflow-auto rounded-[var(--radius-control)] border border-[var(--action-subtle-border)] bg-[var(--surface-card-bg)] p-2 shadow-[var(--shadow-overlay)] backdrop-blur-xl";
}

type PillSelectProps = {
  pickerId: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
  widthClassName?: string;
  appearance?: "admin" | "studio";
  icon?: LucideIcon;
  iconOnly?: boolean;
  menuAlign?: "start" | "end";
  viewportOverlay?: boolean;
  viewportMenuMinWidth?: number;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  triggerClassName?: string;
  choiceIcon?: (choice: PillSelectChoice) => LucideIcon | null | undefined;
  label: string;
  triggerLabel?: string;
  choices: PillSelectChoice[];
  selectedValue?: string;
  menuTitle?: string;
  menuLeadingContent?: ReactNode;
  selectedChoiceFirst?: boolean;
  onSelect: (value: string) => void;
  className?: string;
};

export function PillSelect({
  pickerId,
  open,
  onToggle,
  onClose,
  widthClassName,
  appearance = "studio",
  icon: Icon,
  iconOnly = false,
  menuAlign = "start",
  viewportOverlay = false,
  viewportMenuMinWidth,
  triggerRef,
  triggerClassName,
  choiceIcon,
  label,
  triggerLabel,
  choices,
  selectedValue,
  menuTitle,
  menuLeadingContent,
  selectedChoiceFirst,
  onSelect,
  className,
}: PillSelectProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const { menuPlacement, menuStyle, popover } = usePillSelectPlacement({
    containerRef,
    menuRef,
    pickerId,
    open,
    appearance,
    menuAlign,
    iconOnly,
    viewportOverlay,
    viewportMenuMinWidth,
  });
  const [canScrollUp, setCanScrollUp] = useState(false);
  const [canScrollDown, setCanScrollDown] = useState(false);
  const normalizedTitle = (
    menuTitle ?? pickerId.replaceAll("-", " ").replaceAll("_", " ")
  ).replace(/\b\w/g, (letter) => letter.toUpperCase());
  const selectedChoice =
    choices.find((choice) => choice.value === selectedValue) ??
    choices.find((choice) => choice.label === label) ??
    null;
  const SelectedIcon = selectedChoice
    ? (choiceIcon?.(selectedChoice) ?? Icon)
    : Icon;
  const showSelectedChoiceFirst =
    selectedChoiceFirst ?? appearance === "studio";
  const fallbackChoices =
    appearance === "studio" && showSelectedChoiceFirst && selectedChoice
      ? choices.filter((choice) => choice.value !== selectedChoice.value)
      : choices;
  const groupedFallbackChoices = fallbackChoices
    .map((choice, index) => ({ choice, index }))
    .sort((left, right) => {
      const leftOrder = left.choice.groupOrder ?? 0;
      const rightOrder = right.choice.groupOrder ?? 0;
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return left.index - right.index;
    });

  useEffect(() => {
    if (!open) {
      return;
    }

    function closeOnOutsidePointerDown(event: PointerEvent) {
      const target = event.target;
      const container = containerRef.current;
      if (target instanceof Node && container?.contains(target)) {
        return;
      }
      onClose();
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const trigger = containerRef.current?.querySelector("button");
      if (!trigger || trigger.closest("[inert]")) return;
      // A nested picker handles Escape before its parent menu.
      if (
        menuRef.current?.querySelector(
          '[data-studio-picker] [aria-expanded="true"]',
        )
      )
        return;
      event.preventDefault();
      trigger.focus();
      onClose();
    }

    window.addEventListener("pointerdown", closeOnOutsidePointerDown);
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      window.removeEventListener("pointerdown", closeOnOutsidePointerDown);
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [onClose, open]);

  const updateScrollIndicators = useCallback(() => {
    const menu = menuRef.current;
    if (!menu) {
      setCanScrollUp(false);
      setCanScrollDown(false);
      return;
    }
    const nextCanScrollUp = menu.scrollTop > 4;
    const nextCanScrollDown =
      menu.scrollTop + menu.clientHeight < menu.scrollHeight - 4;
    setCanScrollUp(nextCanScrollUp);
    setCanScrollDown(nextCanScrollDown);
  }, []);

  useLayoutEffect(() => {
    if (!open) {
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      updateScrollIndicators();
    });

    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [
    open,
    updateScrollIndicators,
    fallbackChoices.length,
    selectedChoice?.value,
  ]);

  function selectChoice(value: string) {
    containerRef.current?.querySelector("button")?.focus();
    onSelect(value);
    onClose();
  }

  function closeOnBlur(event: FocusEvent<HTMLDivElement>) {
    if (
      viewportOverlay &&
      open &&
      event.relatedTarget &&
      !event.currentTarget.contains(event.relatedTarget)
    )
      onClose();
  }

  return (
    <div
      ref={containerRef}
      data-studio-picker
      data-picker-id={pickerId}
      onBlur={closeOnBlur}
      className={cn(
        "relative",
        widthClassName,
        open ? "z-40" : "z-10",
        className,
      )}
    >
      <button
        ref={triggerRef}
        type="button"
        data-testid={`studio-picker-${pickerId}`}
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={onToggle}
        className={cn(pillSelectButtonClassName(appearance), triggerClassName)}
      >
        <PillSelectTriggerContent
          Icon={SelectedIcon}
          label={triggerLabel ?? label}
          iconOnly={iconOnly}
          appearance={appearance}
          open={open}
        />
      </button>

      {open ? (
        <div
          ref={menuRef}
          popover={popover}
          style={menuStyle}
          onScroll={updateScrollIndicators}
          className={cn(
            pillSelectMenuClassName(appearance),
            menuPlacement === "down"
              ? "top-[calc(100%+0.65rem)]"
              : "bottom-[calc(100%+0.65rem)]",
          )}
        >
          {canScrollUp ? (
            <div className="studio-select-scroll-cap pointer-events-none sticky top-0 z-10 -mx-2 -mt-2 mb-2 flex justify-center px-2 pt-2">
              <span className="studio-select-scroll-pill inline-flex h-6 items-center gap-1 rounded-full px-2 text-[0.58rem] font-semibold uppercase tracking-[0.14em] backdrop-blur-xl">
                <ChevronUp className="size-3" />
                More
              </span>
            </div>
          ) : null}
          <div className="grid gap-2">
            {appearance === "studio" ? (
              <div className="studio-select-title px-2 pt-1 text-[0.66rem] font-semibold uppercase tracking-[0.24em]">
                {normalizedTitle}
              </div>
            ) : null}

            {appearance === "studio" &&
            showSelectedChoiceFirst &&
            selectedChoice ? (
              <button
                type="button"
                data-testid={`studio-picker-option-${pickerId}-${selectedChoice.value || "empty"}`}
                aria-pressed={choicePressed(
                  selectedValue,
                  selectedChoice.value,
                )}
                onClick={() => selectChoice(selectedChoice.value)}
                className="studio-select-option-current flex items-center gap-2.5 rounded-[14px] border border-[var(--action-subtle-border)] px-2.5 py-2.5 text-left transition hover:border-[var(--action-warning-border)]"
              >
                {SelectedIcon ? (
                  <span className="studio-select-icon-shell inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px]">
                    <SelectedIcon className="size-4 text-[var(--accent-strong)]" />
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate text-[0.9rem] font-medium text-[var(--text-primary)]">
                  {selectedChoice.label}
                </span>
                <Check className="studio-select-check size-4 shrink-0" />
              </button>
            ) : null}

            <div className="grid gap-1">
              {menuLeadingContent}
              {groupedFallbackChoices.map(({ choice }, index) => {
                const ChoiceIcon = choiceIcon?.(choice) ?? Icon;
                const showGroupLabel = shouldShowGroupLabel(
                  appearance,
                  choice,
                  groupedFallbackChoices[index - 1]?.choice,
                );
                const pressed = choicePressed(selectedValue, choice.value);
                return (
                  <div
                    key={`${pickerId}:${choice.value}`}
                    className="grid gap-1"
                  >
                    {showGroupLabel ? (
                      <div
                        className={cn(
                          "studio-select-group-label px-2.5 pb-0.5 text-[0.56rem] font-semibold uppercase tracking-[0.18em]",
                          index > 0 ? "pt-2" : "pt-0",
                        )}
                      >
                        {choice.groupLabel}
                      </div>
                    ) : null}
                    <PillSelectOption
                      appearance={appearance}
                      choice={choice}
                      icon={ChoiceIcon}
                      pressed={pressed}
                      pickerId={pickerId}
                      onSelect={selectChoice}
                    />
                  </div>
                );
              })}
            </div>
          </div>
          {canScrollDown ? (
            <div className="studio-select-scroll-cap-bottom pointer-events-none sticky bottom-0 z-10 -mx-2 -mb-2 mt-2 flex justify-center px-2 pb-2">
              <span className="studio-select-scroll-pill inline-flex h-6 items-center gap-1 rounded-full px-2 text-[0.58rem] font-semibold uppercase tracking-[0.14em] backdrop-blur-xl">
                More
                <ChevronDown className="size-3" />
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

type PickerPlacementOptions = Pick<PillSelectProps, "pickerId" | "open"> & {
  containerRef: RefObject<HTMLDivElement | null>;
  menuRef: RefObject<HTMLDivElement | null>;
  appearance: "admin" | "studio";
  menuAlign: "start" | "end";
  iconOnly: boolean;
  viewportOverlay: boolean;
  viewportMenuMinWidth?: number;
};

function usePillSelectPlacement({
  containerRef,
  menuRef,
  pickerId,
  open,
  appearance,
  menuAlign,
  iconOnly,
  viewportOverlay,
  viewportMenuMinWidth,
}: PickerPlacementOptions) {
  const [menuPlacement, setMenuPlacement] = useState<"up" | "down">("down");
  const [menuMaxHeight, setMenuMaxHeight] = useState(280);
  const [viewportMenuStyle, setViewportMenuStyle] = useState<CSSProperties>();

  useLayoutEffect(() => {
    if (!open) return;
    const visualViewport = window.visualViewport;

    function updateMenuPlacement(event?: Event) {
      if (event?.target === menuRef.current) return;
      const trigger = containerRef.current?.querySelector("button");
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const viewport = pickerViewportBounds();
      const { placement, maxHeight, anchor } = verticalMenuPlacement(
        rect,
        viewport,
        pickerMenuHeightCap(pickerId),
      );
      setMenuPlacement(placement);
      setMenuMaxHeight(maxHeight);
      if (viewportOverlay)
        setViewportMenuStyle(
          fixedMenuStyle(
            rect,
            menuAlign,
            appearance,
            anchor,
            viewport,
            viewportMenuMinWidth,
          ),
        );
    }

    updateMenuPlacement();
    window.addEventListener("resize", updateMenuPlacement);
    window.addEventListener("scroll", updateMenuPlacement, true);
    visualViewport?.addEventListener("resize", updateMenuPlacement);
    visualViewport?.addEventListener("scroll", updateMenuPlacement);

    return () => {
      window.removeEventListener("resize", updateMenuPlacement);
      window.removeEventListener("scroll", updateMenuPlacement, true);
      visualViewport?.removeEventListener("resize", updateMenuPlacement);
      visualViewport?.removeEventListener("scroll", updateMenuPlacement);
    };
  }, [
    appearance,
    containerRef,
    menuAlign,
    menuRef,
    open,
    pickerId,
    viewportOverlay,
    viewportMenuMinWidth,
  ]);

  useLayoutEffect(() => {
    if (!open || !viewportOverlay) return;
    const menu = menuRef.current;
    // Keep the menu in keyboard order while escaping the scrollable composer.
    menu?.showPopover?.();
    return () => menu?.hidePopover?.();
  }, [menuRef, open, viewportOverlay]);

  return {
    menuPlacement,
    menuStyle: viewportOverlay
      ? { ...viewportMenuStyle, maxHeight: menuMaxHeight }
      : pillSelectMenuStyle(menuMaxHeight, menuAlign, iconOnly),
    popover: viewportOverlay ? ("manual" as const) : undefined,
  };
}

function pickerViewportBounds() {
  const viewport = window.visualViewport;
  if (!viewport)
    return {
      top: 0,
      left: 0,
      bottom: window.innerHeight,
      right: window.innerWidth,
    };
  const { offsetTop, offsetLeft, height, width } = viewport;
  return {
    top: offsetTop,
    left: offsetLeft,
    bottom: offsetTop + height,
    right: offsetLeft + width,
  };
}

type PickerViewportBounds = ReturnType<typeof pickerViewportBounds>;

function verticalMenuPlacement(
  rect: DOMRect,
  viewport: PickerViewportBounds,
  desiredCap: number,
) {
  const gutter = 20;
  const gap = 12;
  const topEdge = viewport.top + gutter;
  const bottomEdge = Math.max(topEdge, viewport.bottom - gutter);
  const downAnchor = Math.min(bottomEdge, Math.max(topEdge, rect.bottom + gap));
  const upAnchor = Math.max(topEdge, Math.min(bottomEdge, rect.top - gap));
  const spaceBelow = bottomEdge - downAnchor;
  const spaceAbove = upAnchor - topEdge;
  const placeBelow =
    spaceBelow >= Math.min(220, desiredCap) || spaceBelow >= spaceAbove;
  return {
    placement: placeBelow ? ("down" as const) : ("up" as const),
    maxHeight: Math.min(placeBelow ? spaceBelow : spaceAbove, desiredCap),
    anchor: placeBelow
      ? { top: downAnchor }
      : { bottom: window.innerHeight - upAnchor },
  };
}

function fixedMenuStyle(
  rect: DOMRect,
  align: "start" | "end",
  appearance: "admin" | "studio",
  verticalAnchor: Pick<CSSProperties, "top" | "bottom">,
  viewport: PickerViewportBounds,
  minimumWidth = 0,
): CSSProperties {
  const viewportLeft = viewport.left + 8;
  const viewportRight = viewport.right - 8;
  const minWidth = Math.min(
    Math.max(rect.width, minimumWidth),
    Math.max(0, viewportRight - viewportLeft),
  );
  const left = Math.min(
    Math.max(viewportLeft, rect.left),
    viewportRight - minWidth,
  );
  const right = Math.max(
    Math.min(viewportRight, rect.right),
    viewportLeft + minWidth,
  );
  const availableWidth =
    align === "start" ? viewportRight - left : right - viewportLeft;
  return {
    position: "fixed",
    top: "auto",
    right: align === "end" ? window.innerWidth - right : "auto",
    bottom: "auto",
    left: align === "start" ? left : "auto",
    margin: 0,
    overscrollBehavior: "contain",
    width: appearance === "admin" ? minWidth : "max-content",
    minWidth,
    maxWidth: Math.min(448, availableWidth),
    ...verticalAnchor,
  };
}

function shouldShowGroupLabel(
  appearance: "admin" | "studio",
  choice: PillSelectChoice,
  previousChoice?: PillSelectChoice,
) {
  return (
    appearance === "studio" &&
    Boolean(choice.groupLabel) &&
    choice.groupLabel !== previousChoice?.groupLabel
  );
}

function choicePressed(selectedValue: string | undefined, value: string) {
  return selectedValue === undefined ? undefined : selectedValue === value;
}

function PillSelectOption({
  appearance,
  choice,
  icon: Icon,
  pressed,
  pickerId,
  onSelect,
}: {
  appearance: "admin" | "studio";
  choice: PillSelectChoice;
  icon?: LucideIcon | null;
  pressed?: boolean;
  pickerId: string;
  onSelect: (value: string) => void;
}) {
  const studio = appearance === "studio";
  const selected = studio && pressed;
  return (
    <button
      type="button"
      data-testid={`studio-picker-option-${pickerId}-${choice.value || "empty"}`}
      aria-pressed={pressed}
      onClick={() => onSelect(choice.value)}
      className={cn(
        studio
          ? "studio-select-option flex items-center gap-2 rounded-[12px] px-2.5 py-2.5 text-left text-[0.8rem] font-medium transition"
          : "admin-select-option",
        selected && "studio-select-option-selected text-[var(--text-primary)]",
      )}
    >
      {studio && Icon ? (
        <span className="studio-select-icon-shell inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px]">
          <Icon className="size-3.5 text-[var(--text-muted)]" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 truncate">{choice.label}</span>
      {selected ? (
        <Check className="studio-select-check size-3.5 shrink-0" />
      ) : null}
    </button>
  );
}

function PillSelectTriggerContent({
  Icon,
  label,
  iconOnly,
  appearance,
  open,
}: {
  Icon?: LucideIcon | null;
  label: string;
  iconOnly: boolean;
  appearance: "admin" | "studio";
  open: boolean;
}) {
  return (
    <>
      {Icon ? (
        <Icon className="size-4 shrink-0 text-[var(--studio-picker-icon-color,var(--accent-strong))]" />
      ) : null}
      <span className={iconOnly ? "sr-only" : "min-w-0 flex-1 truncate"}>
        {label}
      </span>
      {!(iconOnly && Icon) ? (
        <ChevronDown
          className={cn(
            "size-4 shrink-0 transition",
            appearance === "studio"
              ? "studio-select-chevron size-3.5"
              : "text-white/42",
            open ? "rotate-180" : "",
          )}
        />
      ) : null}
    </>
  );
}

function pillSelectMenuStyle(
  maxHeight: number,
  align: "start" | "end",
  iconOnly: boolean,
) {
  return {
    maxHeight: `${maxHeight}px`,
    ...(align === "end" ? { left: "auto", right: 0 } : {}),
    ...(iconOnly
      ? {
          width: "max-content",
          minWidth: "100%",
          maxWidth: "min(28rem, calc(100vw - 64px))",
        }
      : {}),
  };
}
