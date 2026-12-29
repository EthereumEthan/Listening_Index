"use client";

import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { Bookmark, ChevronDown, ChevronUp, ArrowLeft, ArrowRight } from "lucide-react";
import type { SessionRecord, SessionAnalysis, PreviousSession, SessionItem } from "@/lib/types";
import { useConfig } from "@/context/ConfigContext";
import { presentSession, presentSessionHistogram, type PresentedSessionItem } from "@/lib/listening-presentation";
import { calculateSessions, comparePlayIds, safeDuration } from "@/lib/session-calculation";
import { makeAlbumGroupKey, makeArtistGroupKey } from "@/lib/history-parser";
import { useQolPrefs, type SessionGapMinutes } from "@/lib/qol-prefs";
import {
  classifySessionShape,
  classifyTimeOfDay,
  detectAlbumRun,
  extractArtistFlow,
  type TimeOfDayBucket,
} from "@/lib/qol-utils";
import { Artwork } from "../../Artwork";
import { SessionHistogram } from "./SessionHistogram";
import { SessionAnalysisPanel } from "./SessionAnalysisPanel";

const GAP_OPTIONS: readonly SessionGapMinutes[] = [15, 30, 45, 60];
const TIME_FILTERS: readonly { id: "all" | TimeOfDayBucket; label: string }[] = [
  { id: "all", label: "All times" },
  { id: "late-night", label: "Late night" },
  { id: "morning", label: "Morning" },
  { id: "afternoon", label: "Afternoon" },
  { id: "evening", label: "Evening" },
];
const MIN_LENGTH_FILTERS: readonly { id: number; label: string }[] = [
  { id: 0, label: "Any length" },
  { id: 15, label: "15m+" },
  { id: 30, label: "30m+" },
  { id: 60, label: "60m+" },
];

function rebucketSessionsByGap(sessions: SessionRecord[], gapMinutes: SessionGapMinutes): SessionRecord[] {
  if (gapMinutes === 30) return sessions;
  const allTracks: SessionItem[] = [];
  const seenPlayIds = new Set<string>();
  for (const s of sessions) {
    for (const t of s.tracks) {
      const key = t.playId || `${t.id}-${t.playedAt}`;
      if (seenPlayIds.has(key)) continue;
      seenPlayIds.add(key);
      allTracks.push(t);
    }
  }
  if (allTracks.length === 0) return sessions;

  const sorted = [...allTracks].sort(
    (a, b) => Date.parse(a.playedAt) - Date.parse(b.playedAt) || comparePlayIds(a.playId || a.id, b.playId || b.id)
  );
  const gapMs = gapMinutes * 60_000;
  const groups: SessionItem[][] = [];
  for (const track of sorted) {
    const group = groups[groups.length - 1];
    if (!group || Date.parse(track.playedAt) - Date.parse(group[group.length - 1].playedAt) > gapMs) {
      groups.push([track]);
    } else {
      group.push(track);
    }
  }

  const newestOriginalOpen = Boolean(sessions[0]?.isOpen);
  const rebuilt: SessionRecord[] = groups.map((plays, idx) => {
    const earliest = plays[0];
    const latest = plays[plays.length - 1];
    const runtimeMs = Math.max(
      Date.parse(latest.playedAt) - Date.parse(earliest.playedAt) + safeDuration(earliest.durationMs),
      plays.reduce((sum, p) => sum + safeDuration(p.durationMs), 0)
    );
    const recent = [...plays].reverse();
    const top = (keyFn: (p: SessionItem) => string) => {
      const counts = new Map<string, number>();
      for (const p of plays) counts.set(keyFn(p), (counts.get(keyFn(p)) || 0) + 1);
      let winner = recent[0];
      for (const p of recent) {
        if ((counts.get(keyFn(p)) || 0) > (counts.get(keyFn(winner)) || 0)) winner = p;
      }
      return { play: winner, count: counts.get(keyFn(winner)) || 0 };
    };
    const trackTop = top((p) => p.id);
    const albumTop = top((p) => p.albumId || makeAlbumGroupKey(p.artist, p.album));
    const artistTop = top((p) => p.artistId || makeArtistGroupKey(p.artist));
    return {
      id: `gap-${gapMinutes}-${earliest.playId || earliest.id}`,
      startedAt: earliest.playedAt,
      endedAt: latest.playedAt,
      runtimeMs,
      trackCount: plays.length,
      uniqueArtistsCount: new Set(plays.map((p) => p.artistId || makeArtistGroupKey(p.artist))).size,
      isOpen: newestOriginalOpen && idx === groups.length - 1,
      tracks: [...plays].reverse(),
      analysis: {
        firstPlaysCount: plays.filter((p) => p.isFirstPlay).length,
        totalTracks: plays.length,
        topTrack: { id: trackTop.play.id, title: trackTop.play.title, artist: trackTop.play.artist, count: trackTop.count },
        topAlbum: { id: albumTop.play.albumId || undefined, title: albumTop.play.album || "None", artist: albumTop.play.artist, count: albumTop.count },
        topArtist: { id: artistTop.play.artistId || undefined, name: artistTop.play.artist || "None", count: artistTop.count },
      },
    };
  });

  return rebuilt.reverse();
}

interface SessionViewProps {
  sessions: SessionRecord[];
  onSelectSession?: (sessionId: string) => void;
  selectedSessionId?: string;
}

export const SessionView: React.FC<SessionViewProps> = ({
  sessions,
  onSelectSession,
  selectedSessionId: externalSelectedSessionId,
}) => {
  const { visitorTimezone } = useConfig();
  const [prefs, updatePrefs] = useQolPrefs();

  const [internalSelectedSessionId, setInternalSelectedSessionId] = useState<string | undefined>(externalSelectedSessionId);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [isTracksExpanded, setIsTracksExpanded] = useState(false);
  const [isSessionsExpanded, setIsSessionsExpanded] = useState(false);
  const [showLeaderboard, setShowLeaderboard] = useState(false);
  const [timeFilter, setTimeFilter] = useState<"all" | TimeOfDayBucket>("all");
  const [minLengthFilter, setMinLengthFilter] = useState<number>(0);
  const [savedOnly, setSavedOnly] = useState(false);
  const [scrubberIndex, setScrubberIndex] = useState<number | null>(null);

  useEffect(() => {
    if (externalSelectedSessionId) {
      setInternalSelectedSessionId(externalSelectedSessionId);
    }
  }, [externalSelectedSessionId]);

  // #31 Local re-bucketing when user picks a gap threshold other than default 30m
  const effectiveSessions = useMemo(
    () => rebucketSessionsByGap(sessions, prefs.sessionGapMinutes),
    [sessions, prefs.sessionGapMinutes]
  );

  const presentedSessions = useMemo(
    () => effectiveSessions.map((session) => presentSession(session, visitorTimezone)),
    [effectiveSessions, visitorTimezone]
  );

  const histogram = useMemo(
    () => presentSessionHistogram(effectiveSessions, visitorTimezone),
    [effectiveSessions, visitorTimezone]
  );

  const selectedSessionId = useMemo(() => {
    const candidate = prefs.sessionGapMinutes === 30
      ? externalSelectedSessionId || internalSelectedSessionId
      : internalSelectedSessionId;
    if (candidate && presentedSessions.some((s) => s.id === candidate)) {
      return candidate;
    }
    return presentedSessions[0]?.id;
  }, [prefs.sessionGapMinutes, externalSelectedSessionId, internalSelectedSessionId, presentedSessions]);

  const selectedSessionIdValue = selectedSessionId;

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(window.innerWidth < 768);
    };
    handleResize();
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  // Track list container ref to dynamically measure height and fill exact placeholder slots
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const [slotCount, setSlotCount] = useState<number>(10);

  useEffect(() => {
    if (!listRef.current) return;
    const updateSlots = () => {
      if (listRef.current) {
        const height = listRef.current.clientHeight;
        const slots = Math.max(10, Math.floor(height / 54));
        setSlotCount(slots);
      }
    };
    updateSlots();
    const observer = new ResizeObserver(updateSlots);
    observer.observe(listRef.current);
    return () => observer.disconnect();
  }, []);

  // Reset play-order scrubber when active session changes
  useEffect(() => {
    setScrubberIndex(null);
  }, [selectedSessionIdValue]);

  const handleSelectSession = useCallback(
    (id: string) => {
      setInternalSelectedSessionId(id);
      if (prefs.sessionGapMinutes === 30 || sessions.some((s) => s.id === id)) {
        onSelectSession?.(id);
      }
    },
    [onSelectSession, prefs.sessionGapMinutes, sessions]
  );

  // Active session lookup
  const activeSession = useMemo(() => {
    return presentedSessions.find((s) => s.id === selectedSessionId) || presentedSessions[0];
  }, [presentedSessions, selectedSessionId]);

  const activeSessionRaw = useMemo(() => {
    return effectiveSessions.find((s) => s.id === activeSession?.id) || effectiveSessions[0];
  }, [effectiveSessions, activeSession?.id]);

  // The header describes the Session shown, not the newest one
  const isOpen = activeSession?.isOpen || false;

  // Tracks for active session
  const activeTracks: PresentedSessionItem[] = useMemo(() => {
    if (activeSession && activeSession.tracks) {
      return activeSession.tracks;
    }
    return [];
  }, [activeSession]);

  const visibleTracks = isMobile && !isTracksExpanded ? activeTracks.slice(0, 6) : activeTracks;

  // #32 Session shape badge, #35 Album-run detection, #36 Artist flow
  const sessionShape = useMemo(
    () => (activeSessionRaw && activeSessionRaw.trackCount > 0 ? classifySessionShape(activeSessionRaw) : null),
    [activeSessionRaw]
  );

  const albumRun = useMemo(
    () => (activeSessionRaw && activeSessionRaw.trackCount >= 4 ? detectAlbumRun(activeSessionRaw) : null),
    [activeSessionRaw]
  );

  const artistFlow = useMemo(
    () => (activeSessionRaw && activeSessionRaw.trackCount > 0 ? extractArtistFlow(activeSessionRaw, 6) : []),
    [activeSessionRaw]
  );

  // #37 Bookmark & personal note
  const sessionKey = activeSession?.id || activeSession?.startedAt || "";
  const isBookmarked = sessionKey ? prefs.sessionBookmarks.includes(sessionKey) : false;
  const sessionNote = sessionKey ? prefs.sessionNotes[sessionKey] || "" : "";

  const toggleBookmark = useCallback(() => {
    if (!sessionKey) return;
    updatePrefs((prev) => {
      const exists = prev.sessionBookmarks.includes(sessionKey);
      return {
        ...prev,
        sessionBookmarks: exists
          ? prev.sessionBookmarks.filter((id) => id !== sessionKey)
          : [...prev.sessionBookmarks, sessionKey],
      };
    });
  }, [sessionKey, updatePrefs]);

  const handleNoteChange = useCallback(
    (value: string) => {
      if (!sessionKey) return;
      updatePrefs((prev) => {
        const nextNotes = { ...prev.sessionNotes };
        if (value.length === 0) {
          delete nextNotes[sessionKey];
        } else {
          nextNotes[sessionKey] = value;
        }
        return { ...prev, sessionNotes: nextNotes };
      });
    },
    [sessionKey, updatePrefs]
  );

  // #38 Filtered sessions for Previous sessions list
  const filteredPresentedSessions = useMemo(() => {
    return presentedSessions.filter((s) => {
      if (savedOnly && !prefs.sessionBookmarks.includes(s.id)) return false;
      if (minLengthFilter > 0 && s.runtimeMinutes < minLengthFilter) return false;
      if (timeFilter !== "all" && classifyTimeOfDay(s.startedAt, visitorTimezone) !== timeFilter) return false;
      return true;
    });
  }, [presentedSessions, savedOnly, prefs.sessionBookmarks, minLengthFilter, timeFilter, visitorTimezone]);

  // #33 Keyboard ArrowLeft / ArrowRight navigation between sessions
  useEffect(() => {
    const navPool = filteredPresentedSessions.length > 0 ? filteredPresentedSessions : presentedSessions;
    if (navPool.length <= 1) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) {
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;

      const curIdx = navPool.findIndex((s) => s.id === selectedSessionIdValue);
      const baseIdx = curIdx >= 0 ? curIdx : 0;
      const nextIdx = e.key === "ArrowLeft" ? baseIdx - 1 : baseIdx + 1;
      if (nextIdx >= 0 && nextIdx < navPool.length) {
        e.preventDefault();
        handleSelectSession(navPool[nextIdx].id);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [filteredPresentedSessions, presentedSessions, selectedSessionIdValue, handleSelectSession]);

  // #34 Longest-session leaderboard (top 5 by runtime, tie-break trackCount)
  const longestSessions = useMemo(() => {
    return [...presentedSessions]
      .sort((a, b) => b.runtimeMs - a.runtimeMs || b.trackCount - a.trackCount)
      .slice(0, 5);
  }, [presentedSessions]);

  // #39 Scroll highlighted scrubber row into view
  useEffect(() => {
    if (scrubberIndex === null) return;
    const rowEl = rowRefs.current.get(scrubberIndex);
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [scrubberIndex]);

  const scrubbedTrack = scrubberIndex !== null ? activeTracks[scrubberIndex] : null;

  const analysis: SessionAnalysis = useMemo(() => {
    return (
      calculateSessions(activeTracks.map((track) => ({ ...track, id: track.playId, trackId: track.id })))[0]?.analysis || {
        firstPlaysCount: 0,
        totalTracks: 0,
        topTrack: null,
        topAlbum: { title: "None", count: 0 },
        topArtist: { name: "None", count: 0 },
      }
    );
  }, [activeTracks]);

  // #40 Rolling average series for SessionAnalysisPanel sparkline
  const avgSeries = useMemo(() => {
    const chrono = histogram.bars.slice(-20);
    if (chrono.length < 2) return [];
    const windowSize = 3;
    return chrono.map((_, idx) => {
      const start = Math.max(0, idx - windowSize + 1);
      const slice = chrono.slice(start, idx + 1);
      return Math.round(slice.reduce((sum, b) => sum + b.runtimeMinutes, 0) / slice.length);
    });
  }, [histogram.bars]);

  const sessionList: PreviousSession[] = useMemo(
    () =>
      filteredPresentedSessions.slice(0, 20).map((session) => ({
        id: session.id,
        dateStr: session.dateStr,
        durationStr: session.runtimeStr,
        tracksCountStr: `${session.trackCount} ${session.trackCount === 1 ? "track" : "tracks"}`,
        runtimeMinutes: session.runtimeMinutes,
        trackCount: session.trackCount,
      })),
    [filteredPresentedSessions]
  );

  const visibleSessions = isMobile && !isSessionsExpanded ? sessionList.slice(0, 5) : sessionList;

  // Placeholder rows count (at least slotCount rows total)
  const placeholderCount = Math.max(0, slotCount - activeTracks.length);

  // Prev/Next index for subtle nav buttons
  const navPool = filteredPresentedSessions.length > 0 ? filteredPresentedSessions : presentedSessions;
  const activeNavIdx = navPool.findIndex((s) => s.id === selectedSessionIdValue);
  const canGoPrev = activeNavIdx > 0;
  const canGoNext = activeNavIdx >= 0 && activeNavIdx < navPool.length - 1;

  return (
    <div className="w-full mt-4 md:mt-6 select-none">
      {/* #31 & #34 Session toolbar: gap threshold selector + longest sessions toggle + arrow nav */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#191917] font-mono text-[11px]">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[#5A5A55]">Gap threshold</span>
          <div
            className="inline-flex items-center border border-[#1C1C1A] bg-[#0B0B0A]"
            role="radiogroup"
            aria-label="Session gap threshold"
          >
            {GAP_OPTIONS.map((gap) => {
              const active = prefs.sessionGapMinutes === gap;
              return (
                <button
                  key={gap}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => updatePrefs({ sessionGapMinutes: gap })}
                  className={`px-2 py-0.5 cursor-pointer motion-hover focus-ring tabular-nums border-0 ${
                    active
                      ? "bg-[#181614] text-music-accent"
                      : "bg-transparent text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  {gap}m
                </button>
              );
            })}
          </div>
          <span className="text-[#5A5A55] hidden sm:inline">
            {prefs.sessionGapMinutes === 30
              ? "Server grouping (30m gap)"
              : `Re-bucketed locally (${prefs.sessionGapMinutes}m gap)`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {navPool.length > 1 && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                disabled={!canGoPrev}
                onClick={() => canGoPrev && handleSelectSession(navPool[activeNavIdx - 1].id)}
                title="Previous session (ArrowLeft)"
                aria-label="Previous session"
                className="p-1 border border-[#1C1C1A] bg-[#0B0B0A] text-[#8A8A83] hover:text-[#EDEDE8] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer motion-hover focus-ring"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canGoNext}
                onClick={() => canGoNext && handleSelectSession(navPool[activeNavIdx + 1].id)}
                title="Next session (ArrowRight)"
                aria-label="Next session"
                className="p-1 border border-[#1C1C1A] bg-[#0B0B0A] text-[#8A8A83] hover:text-[#EDEDE8] disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer motion-hover focus-ring"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {longestSessions.length > 1 && (
            <button
              type="button"
              onClick={() => setShowLeaderboard((prev) => !prev)}
              aria-expanded={showLeaderboard}
              className="inline-flex items-center gap-1 px-2 py-0.5 border border-[#1C1C1A] bg-[#0B0B0A] text-[#8A8A83] hover:text-[#EDEDE8] hover:border-[#383830] cursor-pointer motion-hover focus-ring"
            >
              <span>Longest sessions</span>
              {showLeaderboard ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* #34 Collapsible longest-session leaderboard strip */}
      {showLeaderboard && longestSessions.length > 0 && (
        <div className="mb-4 border border-[#1C1C1A] bg-[#0B0B0A] p-2.5">
          <div className="flex items-center justify-between mb-2 font-mono text-[11px] text-[#5A5A55]">
            <span>Top 5 longest sessions</span>
            <span className="tabular-nums">By runtime</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
            {longestSessions.map((s, idx) => {
              const isSelected = s.id === selectedSessionIdValue;
              return (
                <button
                  key={`lb-${s.id}`}
                  type="button"
                  onClick={() => handleSelectSession(s.id)}
                  className={`flex flex-col items-start p-2 border text-left cursor-pointer motion-hover focus-ring ${
                    isSelected
                      ? "border-music-accent bg-[#181614]"
                      : "border-[#1C1C1A] bg-[#0E0E0D] hover:border-[#383830]"
                  }`}
                >
                  <div className="flex items-center justify-between w-full font-mono text-[10px] text-[#5A5A55]">
                    <span className="tabular-nums">#{idx + 1}</span>
                    <span>{s.dateStr}</span>
                  </div>
                  <div
                    className={`font-sans text-[13px] mt-0.5 tabular-nums ${
                      isSelected ? "text-music-accent font-medium" : "text-[#EDEDE8]"
                    }`}
                  >
                    {s.runtimeStr}
                  </div>
                  <div className="font-mono text-[10px] text-[#8A8A83] tabular-nums">
                    {s.trackCount} {s.trackCount === 1 ? "track" : "tracks"}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 2-Column Main Band: Left 1.5fr / Right 1fr */}
      <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] gap-4 md:gap-[26px]">
        {/* Left Column: Track list */}
        <div className="min-w-0">
          <div className="flex flex-wrap justify-between items-center gap-2 mb-2 select-none">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="font-mono text-[12px] text-[#5A5A55]">
                {isOpen ? "Current session" : "Last session"}
              </span>
              {/* #32 Session shape badge */}
              {sessionShape && (
                <span className="inline-flex items-center px-2 py-0.5 border border-[#26261F] bg-[#111110] font-mono text-[11px] text-[#A0A099]">
                  {sessionShape}
                </span>
              )}
              {/* #35 Album-run detection badge */}
              {albumRun && (
                <span
                  title={`${albumRun.length} consecutive plays from ${albumRun.album} by ${albumRun.artist}`}
                  className="inline-flex items-center px-2 py-0.5 border border-music-accent/40 bg-[#181614] font-mono text-[11px] text-music-accent truncate max-w-[240px]"
                >
                  Album run · {albumRun.album} ({albumRun.length})
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5">
              {/* #37 Bookmark toggle */}
              {sessionKey && (
                <button
                  type="button"
                  onClick={toggleBookmark}
                  aria-label={isBookmarked ? "Remove session bookmark" : "Bookmark session"}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 border font-mono text-[11px] cursor-pointer motion-hover focus-ring ${
                    isBookmarked
                      ? "border-music-accent/60 bg-[#181614] text-music-accent"
                      : "border-[#1C1C1A] bg-transparent text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  <Bookmark className={`w-3.5 h-3.5 ${isBookmarked ? "fill-current" : ""}`} />
                  <span className="hidden sm:inline">{isBookmarked ? "Saved" : "Save"}</span>
                </button>
              )}
              <span className="font-mono text-[12px] text-[#5A5A55] tabular-nums">
                {activeTracks.length} {activeTracks.length === 1 ? "track" : "tracks"}
              </span>
            </div>
          </div>

          {/* #36 Artist transition flow breadcrumb strip */}
          {artistFlow.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap font-mono text-[11px] text-[#6A6A64] mb-2 py-1 px-2 border border-[#191917] bg-[#0B0B0A]">
              <span className="text-[#5A5A55] flex-none">Flow</span>
              {artistFlow.map((artist, idx) => (
                <React.Fragment key={`${artist}-${idx}`}>
                  {idx > 0 && <span className="text-[#4A4A46]" aria-hidden="true">→</span>}
                  <span className="text-[#A0A099] truncate max-w-[140px]">{artist}</span>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* #39 Play-order scrubber slider */}
          {activeTracks.length > 1 && (
            <div className="mb-2 py-1.5 px-2 border border-[#191917] bg-[#0B0B0A] flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                <span className="text-[#5A5A55] flex-none">Play order</span>
                {scrubbedTrack ? (
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[#EDEDE8] truncate">
                      #{scrubberIndex! + 1}/{activeTracks.length} · {scrubbedTrack.timestamp} · {scrubbedTrack.title}
                    </span>
                    <button
                      type="button"
                      onClick={() => setScrubberIndex(null)}
                      className="text-[#6A6A64] hover:text-[#EDEDE8] cursor-pointer bg-transparent border-0 p-0 flex-none focus-ring"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <span className="text-[#5A5A55]">Scrub to highlight a track</span>
                )}
              </div>
              <input
                type="range"
                min={0}
                max={activeTracks.length - 1}
                step={1}
                value={scrubberIndex ?? 0}
                onChange={(e) => setScrubberIndex(Number(e.target.value))}
                aria-label="Play order scrubber"
                className="taste-slider w-full cursor-pointer focus-ring"
                style={
                  {
                    "--taste-fill": activeTracks.length > 1 ? (scrubberIndex ?? 0) / (activeTracks.length - 1) : 0,
                  } as React.CSSProperties
                }
              />
            </div>
          )}

          {/* Locked Relative-Height Scroll Container on Desktop, Natural Height on Mobile */}
          <div
            ref={listRef}
            className="h-auto md:h-[470px] overflow-y-auto scrollbar-hidden"
            role="list"
          >
            {activeTracks.length === 0 ? (
              <div className="h-[160px] md:h-full flex items-center justify-center font-mono text-[12px] text-[#5A5A55] select-none">
                No tracks in session
              </div>
            ) : (
              <>
                {/* Active Session Track Rows */}
                {visibleTracks.map((track, idx) => {
                  const isSpotifyTrackId = track.id && !track.id.includes(":");
                  const trackHref = isSpotifyTrackId
                    ? `https://open.spotify.com/track/${track.id}`
                    : `https://open.spotify.com/search/${encodeURIComponent(`${track.title} ${track.artist}`)}`;

                  const artistHref = track.artistId
                    ? `https://open.spotify.com/artist/${track.artistId}`
                    : `https://open.spotify.com/search/${encodeURIComponent(track.artist)}`;

                  const albumHref = track.albumId
                    ? `https://open.spotify.com/album/${track.albumId}`
                    : track.album
                      ? `https://open.spotify.com/search/${encodeURIComponent(track.album)}`
                      : undefined;

                  const isScrubHighlighted = scrubberIndex === idx;

                  return (
                    <div
                      key={`${track.id}-${idx}`}
                      ref={(el) => {
                        if (el) rowRefs.current.set(idx, el);
                        else rowRefs.current.delete(idx);
                      }}
                      role="listitem"
                      onClick={() => {
                        window.open(trackHref, "_blank", "noopener,noreferrer");
                      }}
                      className={`group flex items-center gap-2.5 px-1 h-[54px] md:h-[55px] border-b border-[#191917] motion-hover cursor-pointer ${
                        isScrubHighlighted
                          ? "bg-[#181614] border-l-2 border-l-music-accent pl-2 -ml-[2px]"
                          : "hover:bg-[#111110]"
                      }`}
                    >
                      {/* 1. Timestamp (44px, mono 12px, #5A5A55) */}
                      <span className="font-mono text-[12px] text-[#5A5A55] tabular-nums select-none truncate w-[44px] flex-none">
                        {track.timestamp}
                      </span>

                      {/* 2. First-Play Marker (14px, text-music-accent '+', or empty) */}
                      <span className="w-[14px] text-center font-mono text-[12px] text-music-accent select-none flex-none">
                        {track.isFirstPlay ? "+" : ""}
                      </span>

                      {/* 3. Album Art (38px square) */}
                      <Artwork
                        src={track.albumImageUrl}
                        alt={track.album || track.title}
                        size={38}
                        swatchColor={track.swatchColor}
                      />

                      {/* 4. Middle: Stacked Title & (Artist • Album) */}
                      <div className="min-w-0 flex-1 pl-1">
                        <a
                          href={trackHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className={`block font-sans text-[14px] tracking-[-0.01em] truncate group-hover:text-music-accent motion-hover leading-snug no-underline select-none ${
                            isScrubHighlighted ? "text-music-accent" : "text-[#EDEDE8]"
                          }`}
                        >
                          {track.title}
                        </a>
                        <div className="font-mono text-[12.5px] text-[#6A6A64] truncate leading-tight mt-0.5 select-none">
                          <a
                            href={artistHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="hover:text-[#EDEDE8] hover:underline hover:decoration-dotted no-underline text-inherit"
                          >
                            {track.artist}
                          </a>
                          {track.album && (
                            <>
                              {" • "}
                              {albumHref ? (
                                <a
                                  href={albumHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="hover:text-[#EDEDE8] hover:underline hover:decoration-dotted no-underline text-inherit"
                                >
                                  {track.album}
                                </a>
                              ) : (
                                <span>{track.album}</span>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* 5. Duration (mono 12px #8A8A83, right-aligned) */}
                      <span className="font-mono text-[12px] text-[#8A8A83] text-right tabular-nums select-none flex-none w-[40px]">
                        {track.duration || "--:--"}
                      </span>
                    </div>
                  );
                })}

                {/* Placeholder Rows to fill remaining capacity (54px/55px height, hidden on mobile) */}
                {Array.from({ length: placeholderCount }).map((_, idx) => (
                  <div
                    key={`ph-${idx}`}
                    className="hidden md:flex h-[54px] md:h-[55px] border-b border-[#191917] items-center px-1 select-none"
                    aria-hidden="true"
                  />
                ))}
              </>
            )}
          </div>

          {activeTracks.length > 6 && (
            <button
              type="button"
              onClick={() => setIsTracksExpanded((prev) => !prev)}
              className="md:hidden w-full py-1.5 flex items-center justify-center font-mono text-[11px] text-[#5A5A55] hover:text-[#8A8A83] motion-hover cursor-pointer select-none focus-ring"
            >
              {isTracksExpanded ? "Show less ⌃" : `Show all ${activeTracks.length} tracks ⌄`}
            </button>
          )}

          {/* #37 Inline personal note textarea */}
          {sessionKey && (
            <div className="mt-3 pt-2 border-t border-[#191917]">
              <label
                htmlFor="session-personal-note"
                className="block font-mono text-[11px] text-[#5A5A55] mb-1"
              >
                Session note (saved locally)
              </label>
              <textarea
                id="session-personal-note"
                rows={2}
                value={sessionNote}
                onChange={(e) => handleNoteChange(e.target.value)}
                placeholder="Write a personal note for this session..."
                className="w-full bg-[#0B0B0A] border border-[#1C1C1A] focus:border-[#3A3A32] px-2.5 py-1.5 font-mono text-[12px] text-[#EDEDE8] placeholder:text-[#4A4A46] resize-y select-text focus-ring"
              />
            </div>
          )}
        </div>

        {/* Right Column: Analysis + Previous Sessions + Histogram */}
        <div className="flex flex-col gap-4 md:gap-0 md:justify-between h-full min-w-0">
          {/* Analysis Panel (#40 avg session length sparkline) */}
          <SessionAnalysisPanel
            analysis={analysis}
            avgSeries={avgSeries}
            avgRuntimeMinutes={histogram.avgRuntimeMinutes}
          />

          {/* Previous Sessions Panel */}
          <div>
            <div className="flex items-baseline justify-between mb-1.5 select-none">
              <span className="font-mono text-[12px] text-[#5A5A55]">
                Previous sessions
              </span>
              <span className="font-mono text-[11px] text-[#5A5A55] tabular-nums">
                {filteredPresentedSessions.length} shown
              </span>
            </div>

            {/* #38 Time-of-day & minimum length filter chips */}
            <div className="flex flex-col gap-1.5 mb-2">
              <div className="flex flex-wrap gap-1">
                {TIME_FILTERS.map((chip) => {
                  const active = timeFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setTimeFilter(chip.id)}
                      className={`px-1.5 py-0.5 border font-mono text-[10px] cursor-pointer motion-hover focus-ring ${
                        active
                          ? "border-music-accent/60 bg-[#181614] text-music-accent"
                          : "border-[#1C1C1A] bg-[#0B0B0A] text-[#6A6A64] hover:text-[#EDEDE8]"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1">
                {MIN_LENGTH_FILTERS.map((chip) => {
                  const active = minLengthFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setMinLengthFilter(chip.id)}
                      className={`px-1.5 py-0.5 border font-mono text-[10px] cursor-pointer motion-hover focus-ring ${
                        active
                          ? "border-music-accent/60 bg-[#181614] text-music-accent"
                          : "border-[#1C1C1A] bg-[#0B0B0A] text-[#6A6A64] hover:text-[#EDEDE8]"
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSavedOnly((prev) => !prev)}
                  className={`px-1.5 py-0.5 border font-mono text-[10px] cursor-pointer motion-hover focus-ring ${
                    savedOnly
                      ? "border-music-accent/60 bg-[#181614] text-music-accent"
                      : "border-[#1C1C1A] bg-[#0B0B0A] text-[#6A6A64] hover:text-[#EDEDE8]"
                  }`}
                >
                  Saved
                </button>
              </div>
            </div>

            <div
              className="h-auto md:h-[180px] overflow-y-auto scrollbar-hidden -mx-1 px-1 py-0.5"
              role="list"
            >
              {visibleSessions.length === 0 ? (
                <div className="py-6 text-center font-mono text-[11px] text-[#5A5A55]">
                  No sessions match current filters.
                </div>
              ) : (
                visibleSessions.map((sessionItem, idx) => {
                  const sessionId = sessionItem.id || `s${idx + 1}`;
                  const isSelected = sessionId === selectedSessionIdValue;
                  const itemBookmarked = prefs.sessionBookmarks.includes(sessionId);
                  const rawCount = sessionItem.tracksCountStr
                    .replace(" tracks", "")
                    .replace(" track", "");

                  return (
                    <div
                      key={`${sessionItem.dateStr}-${idx}`}
                      role="listitem"
                      tabIndex={0}
                      onClick={() => handleSelectSession(sessionId)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleSelectSession(sessionId);
                        }
                      }}
                      className={`grid grid-cols-[52px_minmax(0,1fr)_28px] gap-2 items-baseline px-1 py-[7px] border-b border-[#191917] cursor-pointer select-none focus-ring ${
                        isSelected
                          ? "bg-[#181614] border-l-2 border-l-music-accent pl-2 -ml-[2px] transition-colors duration-[var(--motion-fast)] ease-snappy"
                          : "hover:bg-[#111110] motion-hover"
                      }`}
                    >
                      {/* Date (mono 12px, #4A4A46) */}
                      <span className="font-mono text-[12px] text-[#4A4A46] tabular-nums select-none">
                        {sessionItem.dateStr}
                      </span>

                      {/* Runtime */}
                      <span
                        className={`font-sans text-[13px] truncate select-none transition-colors duration-[var(--motion-fast)] ease-snappy flex items-center gap-1.5 ${
                          isSelected ? "text-music-accent font-medium" : "text-[#EDEDE8]"
                        }`}
                      >
                        <span className="truncate">{sessionItem.durationStr}</span>
                        {itemBookmarked && (
                          <span
                            aria-label="Bookmarked"
                            className="inline-block w-1.5 h-1.5 rounded-full bg-music-accent flex-none"
                          />
                        )}
                      </span>

                      {/* Count (mono 12px #8A8A83, right-aligned) */}
                      <span className="font-mono text-[12px] text-[#8A8A83] text-right tabular-nums select-none">
                        {rawCount}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {sessionList.length > 5 && (
              <button
                type="button"
                onClick={() => setIsSessionsExpanded((prev) => !prev)}
                className="md:hidden w-full py-2 flex items-center justify-center font-mono text-[11px] text-[#5A5A55] hover:text-[#8A8A83] motion-hover cursor-pointer select-none focus-ring"
              >
                {isSessionsExpanded ? "Show less ⌃" : `Show all ${sessionList.length} sessions ⌄`}
              </button>
            )}
          </div>

          {/* Sessions Histogram */}
          <SessionHistogram
            histogram={histogram}
            selectedSessionId={selectedSessionId}
            onSelectSession={handleSelectSession}
          />
        </div>
      </div>
    </div>
  );
};
