"use client";

import React, { useEffect } from "react";
import { X, Keyboard } from "lucide-react";

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string; desc: string }> }> = [
  {
    title: "Navigation",
    items: [
      { keys: "Ctrl / Cmd + K", desc: "Open command palette" },
      { keys: "1 – 7", desc: "Switch tabs (Overview to Live player)" },
      { keys: "[", desc: "Step date range backward" },
      { keys: "]", desc: "Step date range forward" },
      { keys: "T", desc: "Open quick theme switcher" },
      { keys: "?", desc: "Toggle shortcuts cheat sheet" },
    ],
  },
  {
    title: "Scrolling & playback",
    items: [
      { keys: "J / K", desc: "Scroll down / up smoothly" },
      { keys: "G / Shift + G", desc: "Jump to top / bottom" },
      { keys: "M", desc: "Mute / unmute live radio" },
      { keys: "Shift + R", desc: "Play / stop live radio" },
      { keys: "Left / Right", desc: "Previous / next session (in Sessions)" },
      { keys: "Esc", desc: "Close open modal or popover" },
    ],
  },
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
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
      aria-label="Keyboard shortcuts"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[520px] border border-[var(--border)] bg-[var(--surface)] p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2 font-mono text-[13px] text-[var(--foreground)]">
            <Keyboard className="w-4 h-4 text-music-accent" />
            <span>Keyboard shortcuts</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close shortcuts"
            className="focus-ring p-1 text-[#6A6A64] hover:text-[var(--foreground)] cursor-pointer bg-transparent border-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-4 space-y-5">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title} className="space-y-2">
              <div className="font-mono text-[11px] text-[#6A6A64]">{group.title}</div>
              <div className="divide-y divide-[var(--border)] border border-[var(--border)]">
                {group.items.map((item) => (
                  <div key={item.keys} className="flex items-center justify-between px-3 py-2 text-[12px]">
                    <span className="font-sans text-[var(--foreground)]">{item.desc}</span>
                    <kbd className="font-mono text-[11px] px-1.5 py-0.5 border border-[var(--border)] text-music-accent bg-[var(--background)]">
                      {item.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
