"use client";

import React, { useEffect } from "react";
import { X, ArrowUpRight, Sparkles } from "lucide-react";
import { CHANGELOG_ENTRIES } from "@/lib/qol-utils";
import type { Mode } from "@/lib/types";

interface ChangelogModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateMode?: (mode: Mode) => void;
}

export const ChangelogModal: React.FC<ChangelogModalProps> = ({
  isOpen,
  onClose,
  onNavigateMode,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4"
      role="dialog"
      aria-modal="true"
      aria-label="What's new changelog"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[540px] max-h-[82vh] overflow-y-auto border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2 font-mono text-[13px] text-[var(--foreground)]">
            <Sparkles className="w-4 h-4 text-music-accent" />
            <span>What&apos;s new</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close changelog"
            className="focus-ring p-1 text-[#6A6A64] hover:text-[var(--foreground)] cursor-pointer bg-transparent border-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {CHANGELOG_ENTRIES.map((entry) => (
            <article key={entry.version} className="border-b border-[var(--border)] pb-4 last:border-b-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-2">
                <div className="font-mono text-[12.5px] text-[var(--foreground)]">
                  <span className="text-music-accent mr-2">v{entry.version}</span>
                  <span>{entry.title}</span>
                </div>
                <span className="font-mono text-[11px] text-[#6A6A64]">{entry.date}</span>
              </div>
              <ul className="mt-2 space-y-1.5 text-[12px] text-[#8A8A82] font-sans list-disc pl-4">
                {entry.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              {entry.mode !== undefined && onNavigateMode && (
                <button
                  type="button"
                  onClick={() => {
                    onNavigateMode(entry.mode!);
                    onClose();
                  }}
                  className="mt-2.5 inline-flex items-center gap-1 font-mono text-[11px] text-music-accent hover:underline bg-transparent border-0 p-0 cursor-pointer focus-ring"
                >
                  <span>Try it</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
