"use client";

import { AudioLines, Download, X } from "lucide-react";
import { useId } from "react";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import { IconButton, iconButtonClassName } from "@/components/ui/icon-button";

type StudioImageLightboxProps = {
  src: string;
  alt: string;
  kind?: "images" | "videos" | "audios";
  posterSrc?: string | null;
  onClose: () => void;
  closeLabel?: string;
  fallbackSrc?: string;
  guidance?: "mask" | "markup";
};

export function StudioImageLightbox({
  src,
  alt,
  kind = "images",
  posterSrc,
  onClose,
  closeLabel,
  fallbackSrc,
  guidance,
}: StudioImageLightboxProps) {
  const panelRef = useDialogFocus(onClose);
  const audioTitleId = useId();
  const dismissLabel =
    closeLabel ??
    (kind === "audios"
      ? "Close audio preview"
      : "Close reference image lightbox");

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={`Preview ${alt}`}
      tabIndex={-1}
      data-testid="studio-image-lightbox"
      className="admin-theme-root studio-browser-theme studio-lightbox-root studio-reference-lightbox-root"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {guidance && <GuidanceDownload src={src} label={alt} guidance={guidance} />}
      <IconButton
        appearance="admin"
        icon={X}
        quiet
        size="touch"
        onClick={onClose}
        className="studio-reference-lightbox-close"
        title={dismissLabel}
        aria-label={dismissLabel}
      />
      <div
        className="studio-lightbox-swipe-surface"
        onClick={(event) => event.stopPropagation()}
      >
        {kind === "videos" ? (
          <video
            src={src}
            controls
            autoPlay
            playsInline
            preload="metadata"
            poster={posterSrc ?? undefined}
            className="studio-lightbox-media"
          />
        ) : kind === "audios" ? (
          <div className="studio-reference-lightbox-audio-panel">
            <div className="studio-reference-lightbox-audio-heading">
              <AudioLines
                aria-hidden="true"
                className="studio-reference-lightbox-audio-icon"
              />
              <h2
                id={audioTitleId}
                className="studio-reference-lightbox-audio-title"
              >
                {alt}
              </h2>
            </div>
            <audio
              aria-labelledby={audioTitleId}
              src={src}
              controls
              autoPlay
              preload="metadata"
              className="studio-reference-lightbox-audio-control"
            />
          </div>
        ) : (
          <img
            src={src}
            onError={(event) => {
              if (
                fallbackSrc &&
                event.currentTarget.getAttribute("src") !== fallbackSrc
              )
                event.currentTarget.src = fallbackSrc;
            }}
            alt={alt}
            loading="eager"
            fetchPriority="high"
            decoding="async"
            className="studio-lightbox-media"
            data-guidance-alpha={guidance}
          />
        )}
      </div>
    </div>
  );
}

function GuidanceDownload({ src, label, guidance }: {
  src: string;
  label: string;
  guidance: NonNullable<StudioImageLightboxProps["guidance"]>;
}) {
  return (
    <a
      className={iconButtonClassName({
        appearance: "admin",
        quiet: true,
        size: "touch",
        className: "!absolute left-4 top-4 z-10 md:left-6 md:top-6",
      })}
      href={src}
      download={guidance === "mask" ? "mask.png" : "annotations.png"}
      aria-label={`Download ${label.toLowerCase()}`}
    >
      <Download aria-hidden="true" className="size-5" />
    </a>
  );
}
