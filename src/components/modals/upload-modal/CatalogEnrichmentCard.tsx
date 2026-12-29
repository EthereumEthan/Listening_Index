"use client";

import React from "react";
import { RefreshCw } from "lucide-react";

export interface EnrichmentProgress {
  pending: number;
  enriched: number;
  total: number;
}

export interface CatalogEnrichmentCardProps {
  progress: EnrichmentProgress;
  onRefresh?: () => void;
  isRefreshing?: boolean;
  statusNote?: string | null;
}

export const CatalogEnrichmentCard: React.FC<CatalogEnrichmentCardProps> = ({
  progress,
  onRefresh,
  isRefreshing = false,
  statusNote = null,
}) => {
  const percentage = progress.total > 0
    ? Math.round((progress.enriched / progress.total) * 100)
    : 0;

  const barWidth = progress.total > 0
    ? Math.min(100, (progress.enriched / progress.total) * 100)
    : 0;

  return (
    <div className="border border-[#1C1C1A] bg-[#0E0E0D] p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="text-[#6A6A64] flex items-center gap-1.5 font-bold min-w-0">
          <span className="w-1.5 h-1.5 rounded-full bg-music-accent shrink-0" />
          <span className="truncate">Database enrichment status</span>
        </span>
        <span className="text-[#EDEDE8] font-bold shrink-0">
          {percentage}%{" "}
          <span className="text-[#6A6A64] font-normal">
            ({progress.enriched.toLocaleString()} / {progress.total.toLocaleString()} tracks)
          </span>
        </span>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 w-full bg-[#181816] border border-[#26261F] overflow-hidden">
        <div
          className="h-full w-full origin-left bg-music-accent transition-transform duration-[var(--motion-medium)] ease-out-strong"
          style={{ transform: `scaleX(${barWidth / 100})` }}
        />
      </div>

      <div className="flex items-center justify-between gap-2 text-[10.5px] text-[#6A6A64]">
        <span>
          Enriched: <strong className="text-[#EDEDE8]">{progress.enriched.toLocaleString()}</strong>
        </span>
        <span>
          Still needs enrichment: <strong className="text-amber-500">{progress.pending.toLocaleString()}</strong>
        </span>
      </div>

      {(onRefresh || statusNote) && (
        <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#1C1C1A] text-[10.5px]">
          <span className="text-[#8A8A82] truncate">
            {statusNote
              ? statusNote
              : progress.pending > 0
                ? "Background enrichment runs automatically"
                : "Catalog enrichment is up to date"}
          </span>
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              className="inline-flex items-center gap-1.5 px-2 py-1 border border-[#26261F] text-[#A8A8A2] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer disabled:opacity-50 disabled:cursor-wait shrink-0 motion-hover focus-ring"
              title="Check latest enrichment progress"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
              <span>{isRefreshing ? "Checking..." : "Refresh status"}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

