"use client";

import React from "react";
import { Keyboard, Sparkles } from "lucide-react";
import { SyncStatus, type SyncStatusProps } from "./SyncStatus";

interface ListeningFooterProps extends Omit<SyncStatusProps, "compact"> {
  onOpenChangelog?: () => void;
  onOpenShortcuts?: () => void;
  offlineSnapshotSavedAt?: string | null;
}

/** System status line. The mini-player carries the same status while it shows. */
export const ListeningFooter: React.FC<ListeningFooterProps> = ({
  onOpenChangelog,
  onOpenShortcuts,
  offlineSnapshotSavedAt,
  ...syncProps
}) => {
  return (
    <footer className="h-10 sm:h-11 md:h-12 flex items-center justify-between gap-3 border-t border-[#1C1C1A] bg-[#080808] select-none mt-4 md:mt-3">
      <div className="flex items-center gap-2.5 font-mono text-[11px] text-[#6A6A64]">
        {onOpenChangelog && (
          <button
            type="button"
            onClick={onOpenChangelog}
            className="focus-ring inline-flex items-center gap-1 px-1.5 py-0.5 border border-[var(--border)] bg-transparent text-[#8A8A83] hover:text-music-accent hover:border-music-accent cursor-pointer motion-hover"
            title="What's new changelog"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>v2.4</span>
          </button>
        )}
        {onOpenShortcuts && (
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="focus-ring inline-flex items-center gap-1 text-[#6A6A64] hover:text-[#EDEDE8] bg-transparent border-0 cursor-pointer motion-hover p-0.5"
            title="Keyboard shortcuts (?)"
            aria-label="Open keyboard shortcuts"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Shortcuts (?)</span>
          </button>
        )}
        {offlineSnapshotSavedAt && (
          <span
            className="hidden md:inline text-[10px] text-[#5A5A55]"
            title={`Cached locally at ${offlineSnapshotSavedAt}`}
          >
            Cached offline
          </span>
        )}
      </div>
      <div className="flex items-center font-mono text-[12px]">
        <SyncStatus {...syncProps} />
      </div>
    </footer>
  );
};
