"use client";

import {
  BookOpen,
  Folder,
  Image as ImageIcon,
  Menu,
  Settings,
  SlidersHorizontal,
  Workflow,
  X,
} from "lucide-react";
import {
  useEffect,
  useId,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { StudioCreditBalance } from "@/components/studio/studio-metric-pill";
import { Button, buttonClassName } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";

type StudioMobileMenuProps = {
  remainingCredits?: number | null;
  triggerRef: RefObject<HTMLButtonElement | null>;
  desktopTriggerRef: RefObject<HTMLButtonElement | null>;
  projectContext?: ReactNode;
  onOpenStudio: () => void;
  onOpenProjects: () => void;
  onOpenLibrary?: () => void;
  onOpenPresets: () => void;
  onOpenSettings: () => void;
};

export function StudioMobileMenu(props: StudioMobileMenuProps) {
  const [open, setOpen] = useState(false);
  const { triggerRef } = props;
  const sheetId = useId();

  useEffect(() => {
    const desktop = window.matchMedia?.("(width >= 768px)");
    const dismissOnDesktop = () => {
      if (desktop?.matches) setOpen(false);
    };
    desktop?.addEventListener("change", dismissOnDesktop);
    return () => desktop?.removeEventListener("change", dismissOnDesktop);
  }, []);

  return (
    <div className="studio-mobile-header">
      <div className="studio-mobile-brand">
        <ImageIcon aria-hidden="true" />
        <span>Media Studio</span>
      </div>
      <button
        type="button"
        ref={triggerRef}
        className={buttonClassName({
          variant: "subtle",
          className: "studio-mobile-menu-trigger",
        })}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? sheetId : undefined}
        onClick={() => {
          setOpen(true);
        }}
      >
        <Menu aria-hidden="true" />
        Menu
      </button>
      {open && (
        <StudioMobileMenuSheet
          {...props}
          id={sheetId}
          triggerRef={triggerRef}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}

function StudioMobileMenuSheet({
  id,
  desktopTriggerRef,
  onClose,
  remainingCredits,
  projectContext,
  onOpenStudio,
  onOpenProjects,
  onOpenLibrary,
  onOpenPresets,
  onOpenSettings,
}: StudioMobileMenuProps & { id: string; onClose: () => void }) {
  const panelRef = useDialogFocus(onClose, false, desktopTriggerRef);
  const groups = [
    {
      label: "Workspace",
      actions: [
        { label: "Studio", icon: ImageIcon, onClick: onOpenStudio },
        { label: "Graph", icon: Workflow, onClick: undefined },
        { label: "Projects", icon: Folder, onClick: onOpenProjects },
      ],
    },
    {
      label: "Library",
      actions: [
        ...(onOpenLibrary
          ? [
              {
                label: "Reference library",
                icon: BookOpen,
                onClick: onOpenLibrary,
              },
            ]
          : []),
        {
          label: "Media presets",
          icon: SlidersHorizontal,
          onClick: onOpenPresets,
        },
      ],
    },
    {
      label: null,
      actions: [{ label: "Settings", icon: Settings, onClick: onOpenSettings }],
    },
  ];
  return (
    <div
      className="studio-mobile-menu-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        className="studio-mobile-menu-sheet"
        onKeyDown={(event) => {
          // Leave Tab and Escape to the shared dialog hook; block Studio shortcuts underneath.
          if (!["Tab", "Escape"].includes(event.key)) event.stopPropagation();
        }}
      >
        <div className="studio-mobile-menu-heading">
          <h2 id={`${id}-title`}>Menu</h2>
          <IconButton
            icon={X}
            aria-label="Close menu"
            shape="soft"
            tone="subtle"
            onClick={onClose}
          />
        </div>
        <StudioCreditBalance
          remaining={remainingCredits}
          className="studio-mobile-menu-balance"
        />
        {projectContext && (
          <div className="studio-mobile-project-context" onClick={onClose}>
            <h3>Current project</h3>
            {projectContext}
          </div>
        )}
        <nav
          aria-label="Mobile Studio navigation"
          className="studio-mobile-menu-links"
        >
          {groups.map((group) => (
            <div
              className="studio-mobile-menu-group"
              key={group.label ?? "settings"}
            >
              {group.label && <h3>{group.label}</h3>}
              {group.actions.map(({ label, icon: Icon, onClick }) => (
                <Button
                  key={label}
                  variant="subtle"
                  className="studio-mobile-menu-action"
                  disabled={!onClick}
                  aria-current={label === "Studio" ? "page" : undefined}
                  onClick={
                    onClick &&
                    (() => {
                      // Return focus before opening the destination's own dialog.
                      onClose();
                      onClick();
                    })
                  }
                >
                  <Icon aria-hidden="true" />
                  {label}{" "}
                  {!onClick && (
                    <span className="studio-mobile-menu-availability">
                      Desktop only
                    </span>
                  )}
                </Button>
              ))}
            </div>
          ))}
        </nav>
        <div className="studio-mobile-menu-footer">Media Studio</div>
      </div>
    </div>
  );
}
