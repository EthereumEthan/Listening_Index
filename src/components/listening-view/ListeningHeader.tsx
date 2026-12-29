"use client";

import React from "react";
import { ExternalLink, Search, Sparkles } from "lucide-react";
import { useConfig } from "@/context/ConfigContext";
import { HeaderRadioPlayer } from "./HeaderRadioPlayer";
import { QuickThemePopover } from "./QuickThemePopover";

interface ListeningHeaderProps {
  syncError?: string | null;
  onOpenCommandPalette?: () => void;
  onOpenWrapped?: () => void;
  isThemePopoverOpen?: boolean;
  onThemePopoverOpenChange?: (open: boolean) => void;
}

export const ListeningHeader: React.FC<ListeningHeaderProps> = ({
  syncError,
  onOpenCommandPalette,
  onOpenWrapped,
  isThemePopoverOpen,
  onThemePopoverOpenChange,
}) => {
  const { config } = useConfig();

  return (
    <header className="relative flex items-center justify-between gap-3 select-none pt-3 pb-2 sm:pt-6 md:pt-7 sm:pb-3 md:pb-4">
      <div className="flex items-baseline gap-3 min-w-0">
        <a
          href={config.githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex items-baseline gap-3 focus-ring cursor-pointer bg-transparent border-0 p-0 text-left no-underline min-w-0"
        >
          <h1 className="font-display text-[21px] max-[389px]:text-[18px] md:text-[28px] font-medium tracking-[-0.05em] text-[#EDEDE8] leading-[1.25] truncate">
            {config.title}<span className="text-music-accent">.</span>
          </h1>
        </a>
        {syncError && (
          <span className="font-mono text-[11px] text-[#FF6B6B] shrink-0">
            {syncError}
          </span>
        )}
      </div>

      {/* Right group: live radio + compact QOL triggers + owner link */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
        <HeaderRadioPlayer />

        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            title="Command palette (Ctrl/Cmd + K)"
            aria-label="Open command palette"
            className="focus-ring inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-mono text-[#8A8A83] hover:text-[#EDEDE8] border border-transparent hover:border-[var(--border)] bg-transparent cursor-pointer motion-hover"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">⌘K</span>
          </button>
        )}

        {onOpenWrapped && (
          <button
            type="button"
            onClick={onOpenWrapped}
            title="Wrapped recap deck & receipt export"
            aria-label="Open wrapped recap"
            className="focus-ring hidden sm:inline-flex items-center justify-center p-1.5 text-[#6A6A64] hover:text-music-accent bg-transparent border-0 cursor-pointer motion-hover"
          >
            <Sparkles className="w-4 h-4" />
          </button>
        )}

        <QuickThemePopover
          externalOpen={isThemePopoverOpen}
          onExternalOpenChange={onThemePopoverOpenChange}
        />

        <a
          href={config.siteUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={config.ownerName}
          className="group focus-ring inline-flex items-center gap-2 font-mono text-[13px] sm:text-[16px] text-[#5A5A55] hover:text-[#EDEDE8] motion-hover py-1 pl-1 cursor-pointer bg-transparent border-0 no-underline"
        >
          <span className="hidden lg:inline">{config.ownerName}</span>
          <ExternalLink aria-hidden="true" className="w-4 h-4 mb-0.5" />
        </a>
      </div>
    </header>
  );
};
