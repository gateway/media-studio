"use client";

import { AudioLines, X } from "lucide-react";
import { useId } from "react";
import { useDialogFocus } from "@/components/ui/use-dialog-focus";
import { IconButton } from "@/components/ui/icon-button";

type StudioImageLightboxProps = {
  src: string;
  alt: string;
  kind?: "images" | "videos" | "audios";
  posterSrc?: string | null;
  onClose: () => void;
  closeLabel?: string;
  fallbackSrc?: string;
};

export function StudioImageLightbox({
  src,
  alt,
  kind = "images",
  posterSrc,
  onClose,
  closeLabel,
  fallbackSrc,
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
          />
        )}
      </div>
    </div>
  );
}
