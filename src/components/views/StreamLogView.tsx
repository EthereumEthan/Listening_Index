"use client";

import React from "react";
import { Check, Copy, Download, Search, X } from "lucide-react";
import { StreamLogItem } from "@/lib/types";
import { useConfig } from "@/context/ConfigContext";
import { presentStreamLog } from "@/lib/listening-presentation";
import { scrollBehavior } from "@/lib/motion";
import { useQolPrefs } from "@/lib/qol-prefs";
import {
  annotateStreamLog,
  classifyTimeOfDay,
  formatRelativeTime,
  type TimeOfDayBucket,
} from "@/lib/qol-utils";
import { Artwork } from "../Artwork";

interface StreamLogViewProps {
  entries: StreamLogItem[];
  onLoadMore?: () => void;
  isLoadingMore?: boolean;
  hasMore?: boolean;
  totalPlays?: string;
  isLoading?: boolean;
  onVisibleCountChange?: (count: number) => void;
}

type TimeOfDayFilter = "all" | TimeOfDayBucket;

const TIME_OF_DAY_OPTIONS: Array<{ value: TimeOfDayFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "late-night", label: "Late night" },
  { value: "morning", label: "Morning" },
  { value: "afternoon", label: "Afternoon" },
  { value: "evening", label: "Evening" },
];

function csvEscape(value: string | number | undefined | null): string {
  const s = value == null ? "" : String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const StreamLogView: React.FC<StreamLogViewProps> = ({
  entries: rawEntries,
  onLoadMore,
  isLoadingMore = false,
  hasMore = false,
  totalPlays,
  isLoading = false,
  onVisibleCountChange,
}) => {
  const { visitorTimezone } = useConfig();
  const [prefs, updatePrefs] = useQolPrefs();
  const density = prefs.streamDensity;
  const isCompact = density === "compact";
  const timestampFormat = prefs.timestampFormat;

  const [query, setQuery] = React.useState("");
  const [timeOfDay, setTimeOfDay] = React.useState<TimeOfDayFilter>("all");
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [nowMs, setNowMs] = React.useState<number | null>(null);
  const [selectedDateJump, setSelectedDateJump] = React.useState("");
  const copyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setNowMs(Date.now());
    if (timestampFormat !== "relative") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [timestampFormat]);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  // Filter raw entries before presentation so day separators stay accurate for filtered slices.
  const filteredRawEntries = React.useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    return rawEntries.filter((entry) => {
      if (timeOfDay !== "all" && classifyTimeOfDay(entry.playedAt, visitorTimezone) !== timeOfDay) {
        return false;
      }
      if (!trimmed) return true;
      return (
        entry.title.toLowerCase().includes(trimmed) ||
        entry.artist.toLowerCase().includes(trimmed) ||
        (entry.album || "").toLowerCase().includes(trimmed)
      );
    });
  }, [rawEntries, query, timeOfDay, visitorTimezone]);

  const entries = React.useMemo(
    () => presentStreamLog(filteredRawEntries, visitorTimezone),
    [filteredRawEntries, visitorTimezone]
  );

  const annotatedEntries = React.useMemo(() => annotateStreamLog(entries), [entries]);

  // Starts false to match the server render; the resize effect below sets the real value.
  const [isMobile, setIsMobile] = React.useState<boolean>(false);
  const [mobileVisibleCount, setMobileVisibleCount] = React.useState<number>(25);

  React.useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const prevEntriesLenRef = React.useRef(annotatedEntries.length);
  React.useEffect(() => {
    if (annotatedEntries.length > prevEntriesLenRef.current && prevEntriesLenRef.current > 0) {
      const diff = annotatedEntries.length - prevEntriesLenRef.current;
      setMobileVisibleCount((prev) => {
        if (prev >= prevEntriesLenRef.current) {
          return prev + diff;
        }
        return prev;
      });
    } else if (annotatedEntries.length === 0) {
      setMobileVisibleCount(25);
    }
    prevEntriesLenRef.current = annotatedEntries.length;
  }, [annotatedEntries.length]);

  const renderedEntries = isMobile ? annotatedEntries.slice(0, mobileVisibleCount) : annotatedEntries;
  const canLoadMore = hasMore || (isMobile && mobileVisibleCount < annotatedEntries.length);

  React.useEffect(() => {
    onVisibleCountChange?.(renderedEntries.length);
  }, [renderedEntries.length, onVisibleCountChange]);

  // Unique date groups in currently rendered entries for jump-to-date dropdown.
  const dateGroups = React.useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const item of renderedEntries) {
      if (item.entry.dayGroup && !seen.has(item.entry.dayGroup)) {
        seen.add(item.entry.dayGroup);
        list.push(item.entry.dayGroup);
      }
    }
    return list;
  }, [renderedEntries]);

  const handleJumpToDate = (dayGroup: string) => {
    setSelectedDateJump(dayGroup);
    if (!dayGroup) return;
    const escaped = dayGroup.replace(/"/g, '\\"');
    const container = scrollContainerRef.current;
    const target = container?.querySelector(`[data-day-group="${escaped}"]`) as HTMLElement | null;
    if (!target) return;
    target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  };

  const handleCopyTrack = (event: React.MouseEvent, entry: StreamLogItem) => {
    event.stopPropagation();
    const text = entry.album
      ? `${entry.title} — ${entry.artist} (${entry.album})`
      : `${entry.title} — ${entry.artist}`;
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
    setCopiedId(entry.id);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
  };

  const handleExportCsv = () => {
    const header = ["playedAt", "title", "artist", "album", "duration", "timeOfDay", "trackId"];
    const rows = entries.map((e) =>
      [
        csvEscape(e.playedAt),
        csvEscape(e.title),
        csvEscape(e.artist),
        csvEscape(e.album),
        csvEscape(e.duration),
        csvEscape(classifyTimeOfDay(e.playedAt, visitorTimezone)),
        csvEscape(e.trackId || e.id),
      ].join(",")
    );
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`listening-log-${stamp}.csv`, [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
  };

  const handleExportJson = () => {
    const payload = entries.map((e) => ({
      id: e.id,
      trackId: e.trackId || e.id,
      playedAt: e.playedAt,
      title: e.title,
      artist: e.artist,
      album: e.album,
      durationMs: e.durationMs,
      duration: e.duration,
      timeOfDay: classifyTimeOfDay(e.playedAt, visitorTimezone),
    }));
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`listening-log-${stamp}.json`, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
  };

  const handleScrollToTop = () => {
    const behavior = scrollBehavior();
    if (scrollContainerRef.current && scrollContainerRef.current.scrollTop > 0) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior });
    }
    window.scrollTo({ top: 0, behavior });
  };

  const handleLoadMore = () => {
    if (isLoadingMore) return;
    if (isMobile && mobileVisibleCount < annotatedEntries.length) {
      setMobileVisibleCount((prev) => prev + 25);
    } else {
      onLoadMore?.();
    }
  };

  const hasActiveFilter = query.trim().length > 0 || timeOfDay !== "all";
  const gridColsClass = isCompact
    ? "grid-cols-[62px_26px_minmax(0,1fr)_minmax(0,0.68fr)_62px] md:grid-cols-[68px_26px_minmax(0,1.25fr)_minmax(0,0.72fr)_minmax(0,0.9fr)_68px]"
    : "grid-cols-[62px_38px_minmax(0,1fr)_minmax(0,0.68fr)_62px] md:grid-cols-[68px_38px_minmax(0,1.2fr)_minmax(0,0.72fr)_minmax(0,0.95fr)_68px]";

  return (
    <div className="w-full mt-4 md:mt-6 select-none">
      {/* QOL #21, #23, #24, #28, #29, #30: Compact Stream Log Toolbar */}
      <div className="flex flex-col gap-2 mb-3 px-2 py-2 border border-[#1C1C1A] bg-[#0A0A09]/70 rounded-[var(--theme-radius)]">
        <div className="flex flex-wrap items-center gap-2">
          {/* Live text filter */}
          <div className="relative flex-1 min-w-[180px]">
            <Search
              aria-hidden="true"
              className="w-3.5 h-3.5 text-[#5A5A55] absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none"
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter title, artist, album"
              aria-label="Filter stream log entries"
              className="w-full h-7 pl-7 pr-7 bg-[#0E0E0D] border border-[#1C1C1A] focus:border-music-accent focus:outline-none rounded-[var(--theme-radius)] font-mono text-[11px] text-[#EDEDE8] placeholder:text-[#5A5A55] select-text"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setQuery("")}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-[#6A6A64] hover:text-[#EDEDE8] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Jump-to-date dropdown */}
          {dateGroups.length > 0 && (
            <select
              aria-label="Jump to date"
              value={selectedDateJump}
              onChange={(e) => handleJumpToDate(e.target.value)}
              className="h-7 px-2 bg-[#0E0E0D] border border-[#1C1C1A] focus:border-music-accent focus:outline-none rounded-[var(--theme-radius)] font-mono text-[11px] text-[#8A8A83] cursor-pointer"
            >
              <option value="">Jump to date</option>
              {dateGroups.map((dg) => (
                <option key={dg} value={dg}>
                  {dg}
                </option>
              ))}
            </select>
          )}

          {/* Relative / exact timestamp toggle */}
          <div
            role="group"
            aria-label="Timestamp format"
            className="inline-flex items-center rounded-[var(--theme-radius)] border border-[#1C1C1A] bg-[#0E0E0D] p-[1px]"
          >
            {(["exact", "relative"] as const).map((fmt) => {
              const active = timestampFormat === fmt;
              return (
                <button
                  key={fmt}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updatePrefs({ timestampFormat: fmt })}
                  className={`px-2 py-0.5 font-mono text-[10.5px] rounded-[var(--theme-radius)] cursor-pointer motion-hover ${
                    active ? "bg-[#1C1C1A] text-music-accent" : "text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  {fmt === "exact" ? "Exact" : "Relative"}
                </button>
              );
            })}
          </div>

          {/* Density toggle */}
          <div
            role="group"
            aria-label="Stream density"
            className="inline-flex items-center rounded-[var(--theme-radius)] border border-[#1C1C1A] bg-[#0E0E0D] p-[1px]"
          >
            {(["comfortable", "compact"] as const).map((d) => {
              const active = density === d;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={active}
                  onClick={() => updatePrefs({ streamDensity: d })}
                  className={`px-2 py-0.5 font-mono text-[10.5px] rounded-[var(--theme-radius)] cursor-pointer motion-hover ${
                    active ? "bg-[#1C1C1A] text-music-accent" : "text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  {d === "comfortable" ? "Comfy" : "Compact"}
                </button>
              );
            })}
          </div>

          {/* Export CSV / JSON */}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1 h-7 px-2 border border-[#1C1C1A] hover:border-music-accent hover:text-music-accent disabled:opacity-40 disabled:cursor-not-allowed rounded-[var(--theme-radius)] bg-[#0E0E0D] font-mono text-[10.5px] text-[#8A8A83] cursor-pointer motion-hover"
              title="Export filtered entries as CSV"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={handleExportJson}
              className="inline-flex items-center gap-1 h-7 px-2 border border-[#1C1C1A] hover:border-music-accent hover:text-music-accent disabled:opacity-40 disabled:cursor-not-allowed rounded-[var(--theme-radius)] bg-[#0E0E0D] font-mono text-[10.5px] text-[#8A8A83] cursor-pointer motion-hover"
              title="Export filtered entries as JSON"
            >
              <Download className="w-3.5 h-3.5" />
              JSON
            </button>
          </div>
        </div>

        {/* Time-of-day filter chips + live match count */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Time of day filter">
            {TIME_OF_DAY_OPTIONS.map((opt) => {
              const active = timeOfDay === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setTimeOfDay(opt.value)}
                  className={`px-2 py-0.5 rounded-[var(--theme-radius)] border font-mono text-[10.5px] cursor-pointer motion-hover ${
                    active
                      ? "border-music-accent/60 bg-[#111110] text-music-accent"
                      : "border-[#1C1C1A] bg-[#0E0E0D] text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
          {hasActiveFilter && (
            <span className="font-mono text-[10.5px] text-[#6A6A64] tabular-nums">
              {entries.length} matching {rawEntries.length} loaded
            </span>
          )}
        </div>
      </div>

      {/* 1. Header Row (Placed outside scroll container) */}
      <div className={`grid ${gridColsClass} gap-2.5 px-1 pb-2 border-b border-[#1C1C1A] text-[#5A5A55] font-mono text-[12px]`}>
        <span>Time</span>
        <span />
        <span>Title</span>
        <span>Artist</span>
        <span className="hidden md:inline">Album</span>
        <span className="text-right">Dur</span>
      </div>

      {/* 2. Scrollable Body Container (h-auto on mobile, fixed h-[544px] on desktop) */}
      <div
        ref={scrollContainerRef}
        className="w-full h-auto md:h-[544px] overflow-y-auto overflow-x-hidden scrollbar-hidden"
        role="list"
      >
        {entries.length === 0 ? (
          isLoading && rawEntries.length === 0 ? (
            Array.from({ length: 9 }).map((_, idx) => (
              <div
                key={idx}
                className={`grid ${gridColsClass} gap-2.5 px-1 py-2 border-b border-[#191917] items-center animate-pulse`}
              >
                <div className="h-3 bg-[#191917] rounded w-10" />
                <div className={`${isCompact ? "w-[26px] h-[26px]" : "w-[38px] h-[38px]"} rounded bg-[#141413]`} />
                <div className="h-3.5 bg-[#191917] rounded w-32 max-w-[80%]" />
                <div className="h-3 bg-[#141413] rounded w-20 max-w-[75%]" />
                <div className="h-3 bg-[#141413] rounded w-24 max-w-[75%] hidden md:block" />
                <div className="h-3 bg-[#191917] rounded w-8 ml-auto" />
              </div>
            ))
          ) : (
            <div className="flex flex-col items-center justify-center gap-2 min-h-[240px] md:h-full font-mono text-[12px] text-[#5A5A55] select-none">
              <span>{hasActiveFilter ? "No plays match current filters" : "No plays"}</span>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setTimeOfDay("all");
                  }}
                  className="px-2.5 py-1 border border-[#26261F] hover:border-music-accent hover:text-music-accent rounded-[var(--theme-radius)] font-mono text-[11px] text-[#8A8A83] cursor-pointer motion-hover"
                >
                  Clear filters
                </button>
              )}
            </div>
          )
        ) : (
          <>
            {renderedEntries.map(({ entry, repeatCount, isFirstSeenArtist, isFirstSeenTrack }) => {
              const trackId = entry.trackId || entry.id;
              const isDelisted = entry.status === "[DELISTED]";
              const relativeTime = nowMs !== null ? formatRelativeTime(entry.playedAt, nowMs) : "";
              const displayTime =
                timestampFormat === "relative" && relativeTime ? relativeTime : entry.timeStr;
              const timeTooltip = relativeTime ? `${entry.timeStr} · ${relativeTime}` : entry.timeStr;
              const isCopied = copiedId === entry.id;

              return (
                <React.Fragment key={entry.id}>
                  {/* Sticky day separator row if dayGroup changes */}
                  {entry.dayGroup && (
                    <div
                      data-day-group={entry.dayGroup}
                      className="sticky top-0 z-10 pt-2.5 pb-1.5 px-1 bg-[var(--background)]/92 backdrop-blur-sm border-b border-[#1C1C1A] select-none"
                    >
                      <span className="font-mono text-[12px] text-[#8A8A83]">
                        {entry.dayGroup}
                      </span>
                    </div>
                  )}

                  {/* Session gap separator if time gap > 30 minutes */}
                  {entry.sessionGap && (
                    <div className="flex items-center gap-2.5 py-[9px] px-1 border-b border-[#191917] select-none">
                      <span className="font-mono text-[12px] text-[#4A4A46]">
                        ⌄ {entry.sessionGap.durationStr}
                      </span>
                      <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
                      <span className="font-mono text-[12px] text-[#4A4A46]">
                        {entry.sessionGap.sessionGapLabel}
                      </span>
                    </div>
                  )}

                  {/* Data Row */}
                  <div
                    role="listitem"
                    onClick={() =>
                      window.open(
                        `https://open.spotify.com/track/${trackId}`,
                        "_blank",
                        "noopener,noreferrer"
                      )
                    }
                    className={`group grid ${gridColsClass} gap-2.5 px-1 ${
                      isCompact ? "h-[38px]" : "h-[54px]"
                    } items-center hover:bg-[#111110] motion-hover cursor-pointer border-b border-[#191917]`}
                  >
                    {/* TIME */}
                    <span
                      title={timeTooltip}
                      className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#5A5A55] tabular-nums select-none truncate`}
                    >
                      {displayTime}
                    </span>

                    {/* ARTWORK */}
                    <Artwork
                      src={entry.albumImageUrl}
                      alt={entry.album || entry.title}
                      size={isCompact ? 26 : 38}
                      swatchColor={entry.swatchColor}
                      isDelisted={isDelisted}
                    />

                    {/* TITLE + repeat badge + first-seen pill */}
                    <div className="min-w-0 flex items-center gap-1.5 overflow-hidden">
                      <a
                        href={`https://open.spotify.com/track/${trackId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className={`min-w-0 truncate font-sans ${
                          isCompact ? "text-[12.5px]" : "text-[14px]"
                        } tracking-[-0.01em] text-[#EDEDE8] group-hover:text-music-accent leading-snug no-underline motion-hover select-none`}
                      >
                        {entry.title}
                      </a>
                      {repeatCount > 1 && (
                        <span
                          className="flex-none px-1 py-0 rounded-[var(--theme-radius)] border border-[#26261F] bg-[#141413] font-mono text-[10px] text-music-accent tabular-nums"
                          title={`Played ${repeatCount} times consecutively`}
                        >
                          ×{repeatCount}
                        </span>
                      )}
                      {isFirstSeenArtist ? (
                        <span
                          className="hidden sm:inline-flex flex-none px-1.5 py-0 rounded-[var(--theme-radius)] border border-music-accent/40 text-music-accent font-mono text-[10px] whitespace-nowrap"
                          title="First recorded play of this artist in loaded slice"
                        >
                          New artist
                        </span>
                      ) : isFirstSeenTrack ? (
                        <span
                          className="hidden sm:inline-flex flex-none px-1.5 py-0 rounded-[var(--theme-radius)] border border-[#26261F] text-[#8A8A83] font-mono text-[10px] whitespace-nowrap"
                          title="First recorded play of this track in loaded slice"
                        >
                          First play
                        </span>
                      ) : null}
                    </div>

                    {/* ARTIST */}
                    <div className="min-w-0 truncate">
                      {entry.artistId ? (
                        <a
                          href={`https://open.spotify.com/artist/${entry.artistId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#6A6A64] hover:text-[#EDEDE8] hover:underline hover:decoration-dotted truncate leading-tight no-underline motion-hover select-none`}
                        >
                          {entry.artist}
                        </a>
                      ) : (
                        <span className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#6A6A64] truncate leading-tight select-none`}>
                          {entry.artist}
                        </span>
                      )}
                    </div>

                    {/* ALBUM */}
                    <div className="min-w-0 truncate hidden md:block">
                      {entry.albumId ? (
                        <a
                          href={`https://open.spotify.com/album/${entry.albumId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#6A6A64] hover:text-[#EDEDE8] hover:underline hover:decoration-dotted truncate leading-tight no-underline motion-hover select-none`}
                        >
                          {entry.album}
                        </a>
                      ) : (
                        <span className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#6A6A64] truncate leading-tight select-none`}>
                          {entry.album}
                        </span>
                      )}
                    </div>

                    {/* DUR + quick copy button */}
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Copy ${entry.title} by ${entry.artist}`}
                        title={isCopied ? "Copied" : "Copy track info"}
                        onClick={(e) => handleCopyTrack(e, entry)}
                        className="p-0.5 text-[#5A5A55] hover:text-music-accent opacity-70 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 motion-hover cursor-pointer"
                      >
                        {isCopied ? (
                          <Check className="w-3.5 h-3.5 text-music-accent" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <span className={`font-mono ${isCompact ? "text-[11px]" : "text-[12px]"} text-[#8A8A83] tabular-nums text-right select-all`}>
                        {entry.duration}
                      </span>
                    </div>
                  </div>
                </React.Fragment>
              );
            })}

            {/* Bottom Pagination Controls or Terminal Genesis Record */}
            {canLoadMore ? (
              <div className="w-full py-5 px-1 select-none font-mono text-[12px] flex items-center gap-3">
                <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
                <div className="inline-flex items-center gap-[4px]">
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={handleLoadMore}
                    className={`group relative hit-area press focus-ring font-mono text-[12px] px-3.5 py-1.5 border border-[#26261F] hover:border-music-accent hover:text-music-accent text-[#8A8A83] bg-[#0A0A09] motion-hover flex items-center gap-2 ${isLoadingMore ? "cursor-wait opacity-80" : "cursor-pointer"
                      }`}
                  >
                    <span className="md:hidden">
                      {isLoadingMore ? "Fetching plays..." : "Load 25 more plays"}
                    </span>
                    <span className="hidden md:inline">
                      {isLoadingMore ? "Fetching plays..." : "Load 50 more plays"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleScrollToTop}
                    title="Scroll to top of stream log"
                    className="group relative hit-area press focus-ring font-mono text-[12px] px-2.5 py-1.5 border border-[#26261F] hover:border-music-accent hover:text-music-accent text-[#8A8A83] bg-[#0A0A09] motion-hover cursor-pointer flex items-center justify-center"
                  >
                    ↑
                  </button>
                </div>
                <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
              </div>
            ) : (
              <div className="w-full py-5 px-1 select-none font-mono text-[12px] flex items-center gap-3">
                <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
                <div className="inline-flex items-center gap-[4px]">
                  <div className="font-mono text-[12px] px-3.5 py-1.5 border border-[#1C1C1A] text-[#4A4A46] bg-[#0A0A09] flex items-center gap-2">
                    <span>All {totalPlays || entries.length} historical plays archived</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleScrollToTop}
                    title="Scroll to top of stream log"
                    className="group relative hit-area press focus-ring font-mono text-[12px] px-2.5 py-1.5 border border-[#26261F] hover:border-music-accent hover:text-music-accent text-[#8A8A83] bg-[#0A0A09] motion-hover cursor-pointer flex items-center justify-center"
                  >
                    ↑
                  </button>
                </div>
                <span className="flex-1 h-[1px] bg-[#1C1C1A]" />
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
