"use client";

import React, { useMemo } from "react";
import { SessionAnalysis } from "@/lib/types";

export interface SessionAnalysisPanelProps {
  analysis: SessionAnalysis;
  avgSeries?: number[];
  avgRuntimeMinutes?: number;
}

export const SessionAnalysisPanel: React.FC<SessionAnalysisPanelProps> = ({
  analysis,
  avgSeries,
  avgRuntimeMinutes,
}) => {
  const activeTopTrack = analysis.topTrack;

  const topTrackHref = useMemo(() => {
    if (!activeTopTrack) return undefined;
    const isSpotifyId = activeTopTrack.id && !activeTopTrack.id.includes(":");
    return isSpotifyId
      ? `https://open.spotify.com/track/${activeTopTrack.id}`
      : `https://open.spotify.com/search/${encodeURIComponent(`${activeTopTrack.title} ${activeTopTrack.artist || ""}`.trim())}`;
  }, [activeTopTrack]);

  const topAlbumHref = useMemo(() => {
    if (!analysis.topAlbum || analysis.topAlbum.title === "None") return undefined;
    return analysis.topAlbum.id
      ? `https://open.spotify.com/album/${analysis.topAlbum.id}`
      : `https://open.spotify.com/search/${encodeURIComponent(analysis.topAlbum.title)}`;
  }, [analysis.topAlbum]);

  const topArtistHref = useMemo(() => {
    if (!analysis.topArtist || analysis.topArtist.name === "None") return undefined;
    return analysis.topArtist.id
      ? `https://open.spotify.com/artist/${analysis.topArtist.id}`
      : `https://open.spotify.com/search/${encodeURIComponent(analysis.topArtist.name)}`;
  }, [analysis.topArtist]);

  const sparkline = useMemo(() => {
    if (!avgSeries || avgSeries.length < 2) return null;
    const width = 160;
    const height = 28;
    const padY = 3;
    const maxVal = Math.max(...avgSeries, 1);
    const stepX = width / Math.max(avgSeries.length - 1, 1);
    const points = avgSeries.map((val, i) => {
      const x = Math.round(i * stepX * 10) / 10;
      const y = Math.round((height - padY - (val / maxVal) * (height - padY * 2)) * 10) / 10;
      return { x, y, val };
    });
    const linePath = points.map((p) => `${p.x},${p.y}`).join(" ");
    const areaPath = `M 0,${height} L ${points.map((p) => `${p.x},${p.y}`).join(" L ")} L ${width},${height} Z`;
    const avgVal =
      typeof avgRuntimeMinutes === "number"
        ? avgRuntimeMinutes
        : Math.round(avgSeries.reduce((s, v) => s + v, 0) / avgSeries.length);
    const avgY = Math.round((height - padY - (Math.min(avgVal, maxVal) / maxVal) * (height - padY * 2)) * 10) / 10;
    return { width, height, linePath, areaPath, avgY, avgVal, lastPoint: points[points.length - 1] };
  }, [avgSeries, avgRuntimeMinutes]);

  return (
    <div>
      <span className="font-mono text-[12px] text-[#5A5A55] block mb-2 select-none">
        Analysis
      </span>

      {/* First plays */}
      <div className="flex justify-between items-baseline gap-3 py-2 px-1 border-b border-[#191917] select-none">
        <span className="font-mono text-[12px] text-[#5A5A55]">
          First plays
        </span>
        <span className="font-mono text-[13px] text-[#EDEDE8] tabular-nums">
          {analysis.firstPlaysCount}
        </span>
      </div>

      {/* Top track */}
      <div
        onClick={() => topTrackHref && window.open(topTrackHref, "_blank", "noopener,noreferrer")}
        className={`flex justify-between items-baseline gap-3 py-2 px-1 border-b border-[#191917] select-none ${
          topTrackHref ? "group cursor-pointer hover:bg-[#111110] motion-hover" : ""
        }`}
      >
        <span className="font-mono text-[12px] text-[#5A5A55] flex-none">
          Top track
        </span>
        <span className="font-sans text-[13px] text-right truncate min-w-0 text-[#EDEDE8] group-hover:text-music-accent motion-hover">
          {activeTopTrack ? (
            <>
              <a
                href={topTrackHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="hover:underline no-underline text-inherit"
              >
                {activeTopTrack.title}
              </a>{" "}
              <span className="font-mono text-[#8A8A83] ml-1">
                {activeTopTrack.count}
              </span>
            </>
          ) : (
            <span className="text-[#4A4A46]">—</span>
          )}
        </span>
      </div>

      {/* Top album */}
      {analysis.topAlbum && (
        <div
          onClick={() => topAlbumHref && window.open(topAlbumHref, "_blank", "noopener,noreferrer")}
          className={`flex justify-between items-baseline gap-3 py-2 px-1 border-b border-[#191917] select-none ${
            topAlbumHref ? "group cursor-pointer hover:bg-[#111110] motion-hover" : ""
          }`}
        >
          <span className="font-mono text-[12px] text-[#5A5A55] flex-none">
            Top album
          </span>
          <span className="font-sans text-[13px] text-right truncate min-w-0 text-[#EDEDE8] group-hover:text-music-accent motion-hover">
            {topAlbumHref ? (
              <a
                href={topAlbumHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="hover:underline no-underline text-inherit"
              >
                {analysis.topAlbum.title}
              </a>
            ) : (
              <span>{analysis.topAlbum.title}</span>
            )}{" "}
            <span className="font-mono text-[#8A8A83] ml-1">
              {analysis.topAlbum.count}
            </span>
          </span>
        </div>
      )}

      {/* Top artist */}
      {analysis.topArtist && (
        <div
          onClick={() => topArtistHref && window.open(topArtistHref, "_blank", "noopener,noreferrer")}
          className={`flex justify-between items-baseline gap-3 py-2 px-1 border-b border-[#191917] select-none ${
            topArtistHref ? "group cursor-pointer hover:bg-[#111110] motion-hover" : ""
          }`}
        >
          <span className="font-mono text-[12px] text-[#5A5A55] flex-none">
            Top artist
          </span>
          <span className="font-sans text-[13px] text-right truncate min-w-0 text-[#EDEDE8] group-hover:text-music-accent motion-hover">
            {topArtistHref ? (
              <a
                href={topArtistHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="hover:underline no-underline text-inherit"
              >
                {analysis.topArtist.name}
              </a>
            ) : (
              <span>{analysis.topArtist.name}</span>
            )}{" "}
            <span className="font-mono text-[#8A8A83] ml-1">
              {analysis.topArtist.count}
            </span>
          </span>
        </div>
      )}

      {/* Average session length mini SVG sparkline */}
      {sparkline && (
        <div className="flex items-center justify-between gap-3 py-2 px-1 border-b border-[#191917] select-none">
          <div className="flex flex-col min-w-0">
            <span className="font-mono text-[12px] text-[#5A5A55] leading-tight">
              Avg length
            </span>
            <span className="font-mono text-[11px] text-[#8A8A83] tabular-nums leading-tight mt-0.5">
              {sparkline.avgVal}m rolling
            </span>
          </div>
          <svg
            width={sparkline.width}
            height={sparkline.height}
            viewBox={`0 0 ${sparkline.width} ${sparkline.height}`}
            className="flex-none overflow-visible"
            role="img"
            aria-label={`Session length sparkline averaging ${sparkline.avgVal} minutes`}
          >
            <line
              x1={0}
              y1={sparkline.avgY}
              x2={sparkline.width}
              y2={sparkline.avgY}
              stroke="#3A3A32"
              strokeWidth={1}
              strokeDasharray="2 2"
            />
            <path
              d={sparkline.areaPath}
              fill="var(--music-accent)"
              fillOpacity={0.14}
            />
            <polyline
              points={sparkline.linePath}
              fill="none"
              stroke="var(--music-accent)"
              strokeWidth={1.5}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle
              cx={sparkline.lastPoint.x}
              cy={sparkline.lastPoint.y}
              r={2.2}
              fill="var(--music-accent)"
            />
          </svg>
        </div>
      )}
    </div>
  );
};
