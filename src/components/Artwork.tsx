"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { Maximize2, X } from "lucide-react";

import { getFallbackSwatchColor } from "@/lib/color-utils";
export { getFallbackSwatchColor };

export interface ArtworkLightboxProps {
  isOpen: boolean;
  onClose: () => void;
  src?: string | null;
  alt: string;
  subtitle?: string;
}

export const ArtworkLightbox: React.FC<ArtworkLightboxProps> = ({
  isOpen,
  onClose,
  src,
  alt,
  subtitle,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !src || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Artwork preview: ${alt}`}
      onClick={onClose}
      className="fixed inset-0 z-[120] flex flex-col items-center justify-center bg-[#060605]/88 backdrop-blur-md p-4 sm:p-8 select-none"
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        aria-label="Close artwork preview"
        className="absolute top-4 right-4 sm:top-6 sm:right-6 inline-flex h-9 w-9 items-center justify-center border border-[#2C2C26] bg-[#121210]/90 text-[#EDEDE8] hover:border-music-accent hover:text-music-accent focus-ring cursor-pointer motion-hover"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>

      <div
        onClick={(e) => e.stopPropagation()}
        className="flex flex-col items-center max-w-[min(90vw,560px)]"
      >
        <div className="border border-[#262620] bg-[#0E0E0C] shadow-2xl overflow-hidden">
          <Image
            src={src}
            alt={alt}
            width={640}
            height={640}
            unoptimized={true}
            referrerPolicy="no-referrer"
            className="block w-auto h-auto max-w-[min(88vw,540px)] max-h-[76vh] object-contain"
          />
        </div>
        <div className="mt-3 text-center max-w-full px-2">
          <div className="font-sans text-[14px] text-[#EDEDE8] truncate">{alt}</div>
          {subtitle && (
            <div className="font-mono text-[12px] text-[#8A8A83] truncate mt-0.5">{subtitle}</div>
          )}
          <div className="font-mono text-[11px] text-[#5A5A55] mt-1.5">Press Esc or click outside to close</div>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface ArtworkProps {
  src?: string | null;
  alt: string;
  size?: number;
  swatchColor?: string;
  className?: string;
  isDelisted?: boolean;
  enableLightbox?: boolean;
  lightboxSubtitle?: string;
}

export const Artwork: React.FC<ArtworkProps> = ({
  src,
  alt,
  size = 38,
  swatchColor,
  className = "",
  isDelisted = false,
  enableLightbox = false,
  lightboxSubtitle,
}) => {
  const [hasError, setHasError] = useState(false);
  const [prevSrc, setPrevSrc] = useState(src);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  if (prevSrc !== src) {
    setPrevSrc(src);
    setHasError(false);
    setLightboxOpen(false);
  }

  if (isDelisted) {
    return (
      <span
        className={`flex flex-none items-center justify-center rounded-none select-none border border-[#222220] bg-[#121211] text-[#444440] ${className}`}
        style={{ width: `${size}px`, height: `${size}px` }}
        title="Track delisted on Spotify"
        aria-label="Track delisted"
      >
        <span className="text-[11px] font-mono select-none">✕</span>
      </span>
    );
  }

  if (!src || hasError) {
    const bgColor = swatchColor || getFallbackSwatchColor(alt || "artwork");
    return (
      <span
        className={`block flex-none rounded-none select-none ${className}`}
        style={{
          width: `${size}px`,
          height: `${size}px`,
          backgroundColor: bgColor,
        }}
        aria-hidden="true"
      />
    );
  }

  const imageEl = (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      unoptimized={true}
      onLoad={() => setHasError(false)}
      onError={() => setHasError(true)}
      style={{ width: `${size}px`, height: `${size}px` }}
      className={`block object-cover flex-none rounded-none select-none ${className}`}
      loading="lazy"
      referrerPolicy="no-referrer"
    />
  );

  if (!enableLightbox) {
    return imageEl;
  }

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setLightboxOpen(true);
        }}
        aria-label={`Expand artwork for ${alt}`}
        title="View full artwork"
        className="group/art relative inline-flex flex-none cursor-zoom-in rounded-none border-0 bg-transparent p-0 focus-ring"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        {imageEl}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-0.5 bottom-0.5 flex h-5 w-5 items-center justify-center bg-[#0B0B0A]/75 text-[#EDEDE8] opacity-0 group-hover/art:opacity-100 group-focus-visible/art:opacity-100 transition-opacity duration-150"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </span>
      </button>
      <ArtworkLightbox
        isOpen={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
        src={src}
        alt={alt}
        subtitle={lightboxSubtitle}
      />
    </>
  );
};

