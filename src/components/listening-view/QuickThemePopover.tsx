"use client";

import React, { useEffect, useRef, useState } from "react";
import { Palette } from "lucide-react";
import { THEMES, THEME_IDS, normalizeThemeId, type ThemeId } from "@/lib/themes";
import { useConfig } from "@/context/ConfigContext";
import { applyAccentColorToDom, normalizeHex } from "@/lib/color-utils";
import { applyThemeToDom } from "@/lib/config-utils";

interface QuickThemePopoverProps {
  externalOpen?: boolean;
  onExternalOpenChange?: (open: boolean) => void;
}

export const QuickThemePopover: React.FC<QuickThemePopoverProps> = ({
  externalOpen,
  onExternalOpenChange,
}) => {
  const { config, updateConfig } = useConfig();
  const [internalOpen, setInternalOpen] = useState(false);
  const open = externalOpen ?? internalOpen;
  const setOpen = onExternalOpenChange ?? setInternalOpen;
  const ref = useRef<HTMLDivElement | null>(null);
  const activeId = normalizeThemeId(config.theme);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setOpen]);

  const handlePick = (id: ThemeId) => {
    const def = THEMES[id];
    applyThemeToDom(id);
    applyAccentColorToDom(def.defaultAccent);
    updateConfig({ theme: id, accentColor: normalizeHex(def.defaultAccent) });
    setOpen(false);
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        title="Quick theme switcher (T)"
        aria-label="Quick theme switcher"
        aria-expanded={open}
        className="focus-ring inline-flex items-center justify-center p-1.5 text-[#6A6A64] hover:text-music-accent bg-transparent border-0 cursor-pointer motion-hover"
      >
        <Palette className="w-4 h-4" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Quick theme list"
          className="absolute right-0 mt-2 z-40 w-[230px] max-h-[340px] overflow-y-auto border border-[var(--border)] bg-[var(--surface)] p-1.5 shadow-2xl"
        >
          {THEME_IDS.map((id) => {
            const def = THEMES[id];
            const isSelected = id === activeId;
            return (
              <button
                key={id}
                type="button"
                role="menuitem"
                onClick={() => handlePick(id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left font-mono text-[11.5px] border-0 cursor-pointer ${
                  isSelected
                    ? "bg-[var(--background)] text-music-accent"
                    : "bg-transparent text-[var(--foreground)] hover:bg-[var(--background)]"
                }`}
              >
                <span className="truncate">{def.name}</span>
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/15"
                  style={{ backgroundColor: def.defaultAccent }}
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
