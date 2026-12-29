"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Command, Palette, ArrowRight, Download, Keyboard, Sparkles, Search, X, Pin, Copy } from "lucide-react";
import { THEMES, THEME_IDS, type ThemeId } from "@/lib/themes";
import { fuzzyScore } from "@/lib/qol-utils";
import type { Mode, OverviewData } from "@/lib/types";
import type { ProfileTarget } from "@/lib/search-types";

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  isOpen: boolean;
  onClose: () => void;
  overview: OverviewData;
  isAuthenticated: boolean;
  onSelectMode: (mode: Mode) => void;
  onSelectTheme: (id: ThemeId) => void;
  onOpenProfile: (target: ProfileTarget) => void;
  onExportCsv: () => void;
  onExportPng: () => void;
  onCopyDeepLink: () => void;
  onOpenShortcuts: () => void;
  onOpenWrapped: () => void;
  onOpenChangelog: () => void;
  onPinCurrentRange: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  overview,
  isAuthenticated,
  onSelectMode,
  onSelectTheme,
  onOpenProfile,
  onExportCsv,
  onExportPng,
  onCopyDeepLink,
  onOpenShortcuts,
  onOpenWrapped,
  onOpenChangelog,
  onPinCurrentRange,
}) => {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery("");
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [isOpen]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const modeItems: Array<{ mode: Mode; label: string; key: string }> = [
      { mode: 0, label: "Go to Overview", key: "1" },
      { mode: 1, label: "Go to Stream log", key: "2" },
      { mode: 2, label: "Go to Sessions", key: "3" },
      { mode: 5, label: "Go to Calendar", key: "4" },
      { mode: 6, label: "Go to Atlas", key: "5" },
      { mode: 4, label: "Go to Search", key: "6" },
    ];
    if (isAuthenticated) {
      modeItems.push({ mode: 3, label: "Go to Live player", key: "7" });
    }

    const items: PaletteItem[] = [
      ...modeItems.map((m) => ({
        id: `mode-${m.mode}`,
        group: "Navigation",
        label: m.label,
        hint: m.key,
        icon: <ArrowRight className="w-3.5 h-3.5" />,
        run: () => onSelectMode(m.mode),
      })),
      {
        id: "act-wrapped",
        group: "Actions",
        label: "Open Wrapped recap deck",
        hint: "Deck",
        icon: <Sparkles className="w-3.5 h-3.5" />,
        run: onOpenWrapped,
      },
      {
        id: "act-pin",
        group: "Actions",
        label: "Pin current date range",
        hint: "Bookmark",
        icon: <Pin className="w-3.5 h-3.5" />,
        run: onPinCurrentRange,
      },
      {
        id: "act-link",
        group: "Actions",
        label: "Copy shareable deep link",
        hint: "URL",
        icon: <Copy className="w-3.5 h-3.5" />,
        run: onCopyDeepLink,
      },
      {
        id: "act-png",
        group: "Export",
        label: "Export receipt card (2x PNG)",
        hint: "PNG",
        icon: <Download className="w-3.5 h-3.5" />,
        run: onExportPng,
      },
      {
        id: "act-csv",
        group: "Export",
        label: "Export stream log CSV",
        hint: "CSV",
        icon: <Download className="w-3.5 h-3.5" />,
        run: onExportCsv,
      },
      {
        id: "act-shortcuts",
        group: "Help",
        label: "Keyboard shortcuts",
        hint: "?",
        icon: <Keyboard className="w-3.5 h-3.5" />,
        run: onOpenShortcuts,
      },
      {
        id: "act-changelog",
        group: "Help",
        label: "What's new changelog",
        hint: "v2.4",
        icon: <Sparkles className="w-3.5 h-3.5" />,
        run: onOpenChangelog,
      },
      ...THEME_IDS.map((id) => ({
        id: `theme-${id}`,
        group: "Themes",
        label: `Switch theme: ${THEMES[id].name}`,
        hint: THEMES[id].group,
        icon: <Palette className="w-3.5 h-3.5" />,
        run: () => onSelectTheme(id),
      })),
      ...overview.topTracks.slice(0, 10).map((t) => ({
        id: `track-${t.id}`,
        group: "Top tracks",
        label: t.name,
        hint: t.artist,
        icon: <Search className="w-3.5 h-3.5" />,
        run: () => onOpenProfile({ kind: "track", key: t.id }),
      })),
      ...overview.topArtists.slice(0, 8).map((a) => ({
        id: `artist-${a.key || a.name}`,
        group: "Top artists",
        label: a.name,
        hint: `${a.count.toLocaleString()} plays`,
        icon: <Search className="w-3.5 h-3.5" />,
        run: () => onOpenProfile({ kind: "artist", key: a.key || a.id || a.name }),
      })),
    ];

    return items;
  }, [
    overview,
    isAuthenticated,
    onSelectMode,
    onSelectTheme,
    onOpenProfile,
    onExportCsv,
    onExportPng,
    onCopyDeepLink,
    onOpenShortcuts,
    onOpenWrapped,
    onOpenChangelog,
    onPinCurrentRange,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return allItems.slice(0, 18);
    return allItems
      .map((item) => ({ item, score: Math.max(fuzzyScore(q, item.label), fuzzyScore(q, item.hint ?? "") * 0.7, fuzzyScore(q, item.group) * 0.4) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 20)
      .map((x) => x.item);
  }, [allItems, query]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(filtered.length - 1, i + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].run();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isOpen, filtered, activeIndex, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 pt-[12vh] px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[580px] border border-[var(--border)] bg-[var(--surface)] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--border)] px-3.5 py-3">
          <Command className="w-4 h-4 text-music-accent shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            placeholder="Jump to track, artist, tab, theme, or action..."
            className="w-full bg-transparent border-0 text-[13px] font-mono text-[var(--foreground)] placeholder:text-[#6A6A64] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="focus-ring p-1 text-[#6A6A64] hover:text-[var(--foreground)] bg-transparent border-0 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto divide-y divide-[var(--border)]">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center font-mono text-[12px] text-[#6A6A64]">
              No matching commands
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => {
                  item.run();
                  onClose();
                }}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left border-0 cursor-pointer transition-colors ${
                  idx === activeIndex
                    ? "bg-[var(--background)] text-music-accent"
                    : "bg-transparent text-[var(--foreground)] hover:bg-[var(--background)]"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className={idx === activeIndex ? "text-music-accent" : "text-[#6A6A64]"}>
                    {item.icon}
                  </span>
                  <span className="font-sans text-[13px] truncate">{item.label}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 font-mono text-[10px] text-[#6A6A64]">
                  <span>{item.group}</span>
                  {item.hint && (
                    <span className="px-1.5 py-0.5 border border-[var(--border)] text-[#8A8A82]">
                      {item.hint}
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
