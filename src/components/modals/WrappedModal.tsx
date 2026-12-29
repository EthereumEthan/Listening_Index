"use client";

import React, { useEffect, useState } from "react";
import { X, ChevronLeft, ChevronRight, Download, Copy, Check } from "lucide-react";
import type { OverviewData } from "@/lib/types";
import type { ThemeId } from "@/lib/themes";
import { copyListeningReceiptPng, exportListeningReceiptPng } from "@/lib/export-utils";

interface WrappedModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  ownerName: string;
  rangeLabel: string;
  overview: OverviewData;
  themeId: ThemeId;
  accentColor: string;
}

export const WrappedModal: React.FC<WrappedModalProps> = ({
  isOpen,
  onClose,
  title,
  ownerName,
  rangeLabel,
  overview,
  themeId,
  accentColor,
}) => {
  const [slide, setSlide] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setSlide(0);
      setCopied(false);
    }
  }, [isOpen]);

  const totalSlides = 4;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") setSlide((s) => Math.min(totalSlides - 1, s + 1));
      else if (e.key === "ArrowLeft") setSlide((s) => Math.max(0, s - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const topTrack = overview.topTracks[0];
  const topArtist = overview.topArtists[0];
  const topAlbum = overview.topAlbums[0];

  const handleExportPng = () => {
    void exportListeningReceiptPng({ title, ownerName, rangeLabel, overview, themeId, accentColor });
  };

  const handleCopyPng = async () => {
    try {
      const ok = await copyListeningReceiptPng({ title, ownerName, rangeLabel, overview, themeId, accentColor });
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      // Clipboard API may be blocked in insecure contexts
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Listening recap deck"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[600px] min-h-[420px] flex flex-col justify-between border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div className="font-mono text-[11px] text-[#8A8A82]">
            {ownerName} · {rangeLabel}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close recap deck"
            className="focus-ring p-1 text-[#6A6A64] hover:text-[var(--foreground)] bg-transparent border-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="my-8 text-center space-y-4">
          {slide === 0 && (
            <>
              <div className="font-mono text-[12px] text-music-accent">Listening recap</div>
              <div className="font-display text-[40px] sm:text-[52px] leading-none text-[var(--foreground)] tabular-nums">
                {overview.metrics[0]}
              </div>
              <div className="font-mono text-[13px] text-[#8A8A82]">
                {overview.metrics[1]} tracks · {overview.metrics[2]} artists · {overview.metrics[3]} daily avg
              </div>
            </>
          )}

          {slide === 1 && (
            <>
              <div className="font-mono text-[12px] text-music-accent">Most played track</div>
              <div className="font-display text-[28px] sm:text-[34px] leading-tight text-[var(--foreground)]">
                {topTrack?.name || "No track data"}
              </div>
              <div className="font-mono text-[13px] text-[#8A8A82]">
                {topTrack ? `${topTrack.artist} · ${topTrack.plays.toLocaleString()} plays` : ""}
              </div>
            </>
          )}

          {slide === 2 && (
            <>
              <div className="font-mono text-[12px] text-music-accent">Signature artist &amp; album</div>
              <div className="font-display text-[28px] sm:text-[34px] leading-tight text-[var(--foreground)]">
                {topArtist?.name || "No artist data"}
              </div>
              <div className="font-mono text-[13px] text-[#8A8A82]">
                {topArtist ? `${topArtist.count.toLocaleString()} plays` : ""}
              </div>
              {topAlbum && (
                <div className="pt-3 font-mono text-[12px] text-[var(--foreground)]">
                  Top album: <span className="text-music-accent">{topAlbum.name}</span>
                </div>
              )}
            </>
          )}

          {slide === 3 && (
            <>
              <div className="font-mono text-[12px] text-music-accent">Share your receipt</div>
              <div className="font-display text-[24px] sm:text-[28px] text-[var(--foreground)]">
                {title}.
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleExportPng}
                  className="focus-ring inline-flex items-center gap-1.5 px-4 py-2 border border-music-accent text-music-accent font-mono text-[12px] bg-transparent cursor-pointer hover:bg-music-accent/10"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download 2x PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyPng()}
                  className="focus-ring inline-flex items-center gap-1.5 px-4 py-2 border border-[var(--border)] text-[var(--foreground)] font-mono text-[12px] bg-transparent cursor-pointer hover:border-music-accent"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-music-accent" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? "Copied" : "Copy image"}</span>
                </button>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-[var(--border)]">
          <button
            type="button"
            disabled={slide === 0}
            onClick={() => setSlide((s) => Math.max(0, s - 1))}
            className="focus-ring inline-flex items-center gap-1 font-mono text-[12px] text-[#8A8A82] hover:text-[var(--foreground)] disabled:opacity-35 bg-transparent border-0 cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Prev</span>
          </button>

          <div className="flex items-center gap-1.5">
            {Array.from({ length: totalSlides }).map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Slide ${i + 1}`}
                onClick={() => setSlide(i)}
                className={`h-1.5 rounded-full border-0 cursor-pointer transition-all ${
                  i === slide ? "w-5 bg-music-accent" : "w-1.5 bg-[#4A4A46]"
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={slide === totalSlides - 1}
            onClick={() => setSlide((s) => Math.min(totalSlides - 1, s + 1))}
            className="focus-ring inline-flex items-center gap-1 font-mono text-[12px] text-[#8A8A82] hover:text-[var(--foreground)] disabled:opacity-35 bg-transparent border-0 cursor-pointer"
          >
            <span>Next</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
