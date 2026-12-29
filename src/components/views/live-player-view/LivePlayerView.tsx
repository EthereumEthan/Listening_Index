"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  Heart,
  ListMusic,
  Loader2,
  Radio,
  RefreshCw,
  Timer,
  X,
} from "lucide-react";
import { useConfig } from "@/context/ConfigContext";
import { usePlayer } from "@/context/PlayerContext";
import { formatDurationMs } from "@/lib/format-utils";
import { useQolPrefs, type SpectrumPreset } from "@/lib/qol-prefs";
import type { ProfileTarget } from "@/lib/search-types";
import { SpectrumCanvas, gradientStops } from "./SpectrumCanvas";
import { PlayerTrackMeta } from "./PlayerTrackMeta";
import { resolvePlayerProfileLinks } from "./player-profile-links";

export { gradientStops };

export interface LivePlayerProps {
  latestPlay?: {
    trackId?: string;
    artistId?: string;
    albumId?: string;
    title: string;
    artist: string;
    album: string;
    albumImageUrl?: string | null;
    durationMs?: number;
    duration?: string;
  } | null;
  initialTrack?: {
    name: string;
    artist: string;
    album: string;
    imageUrl?: string;
    durationMs: number;
  };
  sourceMode?: "synthetic" | "live";
  onToggleSourceMode?: () => void;
  onOpenProfile?: (target: ProfileTarget) => void;
}

import { DEFAULT_FALLBACK_TRACK } from "@/lib/fallback-track";
export { DEFAULT_FALLBACK_TRACK };

export function clockToMs(clock?: string | null): number {
  if (!clock) return 0;
  const parts = clock.split(":").map(Number);
  if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
    return (parts[0] * 60 + parts[1]) * 1000;
  }
  if (parts.length === 3 && !isNaN(parts[0]) && !isNaN(parts[1]) && !isNaN(parts[2])) {
    return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  }
  return 0;
}

export interface DisplayTrackParams {
  currentTrack?: {
    id?: string | null;
    name?: string;
    artists?: Array<{ name: string }>;
    album?: { name?: string; images?: Array<{ url: string }> };
  } | null;
  duration?: number;
  latestPlay?: {
    id?: string;
    trackId?: string;
    title?: string;
    artist?: string;
    album?: string;
    albumImageUrl?: string | null;
    durationMs?: number;
    duration?: string;
  } | null;
  initialTrack?: {
    id?: string;
    name?: string;
    artist?: string;
    album?: string;
    imageUrl?: string;
    durationMs?: number;
  } | null;
}

export function resolveDisplayTrack(params: DisplayTrackParams) {
  const { currentTrack, duration = 0, latestPlay, initialTrack } = params;
  return {
    trackId: currentTrack?.id || latestPlay?.trackId || initialTrack?.id || null,
    name:
      currentTrack?.name ||
      latestPlay?.title ||
      initialTrack?.name ||
      DEFAULT_FALLBACK_TRACK.name,
    artist:
      currentTrack?.artists?.map((a) => a.name).join(", ") ||
      latestPlay?.artist ||
      initialTrack?.artist ||
      DEFAULT_FALLBACK_TRACK.artist,
    album:
      currentTrack?.album?.name ||
      latestPlay?.album ||
      initialTrack?.album ||
      DEFAULT_FALLBACK_TRACK.album,
    imageUrl:
      currentTrack?.album?.images?.[0]?.url ||
      latestPlay?.albumImageUrl ||
      initialTrack?.imageUrl ||
      DEFAULT_FALLBACK_TRACK.imageUrl,
    durationMs:
      (duration > 0 ? duration : undefined) ||
      latestPlay?.durationMs ||
      (latestPlay?.duration ? clockToMs(latestPlay.duration) : undefined) ||
      initialTrack?.durationMs ||
      DEFAULT_FALLBACK_TRACK.durationMs,
  };
}

export const msToClock = formatDurationMs;

const SPECTRUM_PRESETS: Array<{ id: SpectrumPreset; label: string }> = [
  { id: "bars", label: "Bars" },
  { id: "waveform", label: "Waveform" },
  { id: "dots", label: "Dots" },
  { id: "vu", label: "VU" },
];

const SLEEP_TIMER_OPTIONS = [0, 15, 30, 60] as const;
type SleepTimerMinutes = (typeof SLEEP_TIMER_OPTIONS)[number];

const LIKED_TRACKS_STORAGE_KEY = "listening_index_liked_tracks_v1";

function loadLikedTrackIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(LIKED_TRACKS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((v): v is string => typeof v === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveLikedTrackIds(ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(LIKED_TRACKS_STORAGE_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore restricted storage errors.
  }
}

interface ParsedLyricLine {
  ms: number;
  text: string;
}

interface LyricsResult {
  synced: ParsedLyricLine[];
  plain: string | null;
  status: "idle" | "loading" | "ready" | "not-found" | "error";
  message?: string;
}

function parseLrc(lrc: string): ParsedLyricLine[] {
  const lines: ParsedLyricLine[] = [];
  const timePattern = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;
  for (const rawLine of lrc.split(/\r?\n/)) {
    const matches = Array.from(rawLine.matchAll(timePattern));
    if (matches.length === 0) continue;
    const text = rawLine.replace(timePattern, "").trim();
    if (!text) continue;
    for (const m of matches) {
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const fracRaw = m[3] ?? "0";
      const fracMs = Number(fracRaw.padEnd(3, "0").slice(0, 3));
      const ms = (min * 60 + sec) * 1000 + fracMs;
      if (Number.isFinite(ms)) lines.push({ ms, text });
    }
  }
  return lines.sort((a, b) => a.ms - b.ms);
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export const LivePlayerView: React.FC<LivePlayerProps> = ({
  latestPlay,
  initialTrack,
  sourceMode: externalSourceMode,
  onToggleSourceMode,
  onOpenProfile,
}) => {
  const config = useConfig().config;
  const [prefs, updatePrefs] = useQolPrefs();
  const {
    playerStatus,
    errorMessage,
    isLinked,
    state,
    currentTrack,
    position,
    duration,
    isPlaying,
    volume,
    shuffle,
    repeatMode,
    checkTokenStatus,
    handleTogglePlay,
    handlePrevious,
    handleNext,
    handleSeek,
    handleVolume,
    handleToggleShuffle,
    handleCycleRepeat,
    selectedContext,
    selectContext,
    contextName,
    userPlaylists,
  } = usePlayer();

  const [isContextSelectorOpen, setIsContextSelectorOpen] = useState(false);
  const [internalSourceMode, setInternalSourceMode] = useState<"synthetic" | "live">("synthetic");
  const sourceMode = externalSourceMode ?? internalSourceMode;
  const internalToggleSourceMode = useCallback(() => {
    setInternalSourceMode((m) => (m === "synthetic" ? "live" : "synthetic"));
  }, []);
  const toggleSourceMode = onToggleSourceMode ?? internalToggleSourceMode;

  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isQueueRefreshing, setIsQueueRefreshing] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [lyricsState, setLyricsState] = useState<LyricsResult>({
    synced: [],
    plain: null,
    status: "idle",
  });
  const lyricsCacheRef = useRef<Map<string, LyricsResult>>(new Map());
  const lyricsFetchNonceRef = useRef(0);

  const [sleepMinutes, setSleepMinutes] = useState<SleepTimerMinutes>(0);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingMs, setSleepRemainingMs] = useState(0);
  const [isSleepMenuOpen, setIsSleepMenuOpen] = useState(false);

  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [likeNotice, setLikeNotice] = useState<string | null>(null);
  const likeNoticeTimerRef = useRef<number | null>(null);

  const displayTrack = resolveDisplayTrack({
    currentTrack,
    duration,
    latestPlay,
    initialTrack,
  });

  const resolvedLinks = resolvePlayerProfileLinks({ currentTrack, latestPlay });
  const profileLinks = resolvedLinks.artists.length
    ? resolvedLinks
    : { ...resolvedLinks, artists: [{ name: displayTrack.artist, target: null }] };

  const repeatLabel =
    repeatMode === 2 ? "Repeat 1" : repeatMode === 1 ? "Repeat All" : "Repeat Off";

  const trackLikeKey = displayTrack.trackId || `${displayTrack.name}::${displayTrack.artist}`;
  const isTrackLiked = likedIds.has(trackLikeKey);

  // Hydrate locally saved likes on mount
  useEffect(() => {
    setLikedIds(loadLikedTrackIds());
    return () => {
      if (likeNoticeTimerRef.current !== null) {
        window.clearTimeout(likeNoticeTimerRef.current);
      }
    };
  }, []);

  const handleToggleLike = useCallback(() => {
    setLikedIds((prev) => {
      const next = new Set(prev);
      const willLike = !next.has(trackLikeKey);
      if (willLike) next.add(trackLikeKey);
      else next.delete(trackLikeKey);
      saveLikedTrackIds(next);
      setLikeNotice(willLike ? "Saved locally" : "Removed locally");
      if (likeNoticeTimerRef.current !== null) {
        window.clearTimeout(likeNoticeTimerRef.current);
      }
      likeNoticeTimerRef.current = window.setTimeout(() => {
        setLikeNotice(null);
        likeNoticeTimerRef.current = null;
      }, 2400);
      return next;
    });
  }, [trackLikeKey]);

  // Refs for latest playback state/handlers inside event listeners & timers
  const isPlayingRef = useRef(isPlaying);
  isPlayingRef.current = isPlaying;
  const handleTogglePlayRef = useRef(handleTogglePlay);
  handleTogglePlayRef.current = handleTogglePlay;
  const handlePreviousRef = useRef(handlePrevious);
  handlePreviousRef.current = handlePrevious;
  const handleNextRef = useRef(handleNext);
  handleNextRef.current = handleNext;

  // #71 Auto-pause radio when Spotify playback transitions to playing
  const prevIsPlayingRef = useRef(false);
  useEffect(() => {
    if (isPlaying && !prevIsPlayingRef.current && prefs.autoPauseRadioOnSpotify) {
      window.dispatchEvent(new Event("listening-index:pause-radio"));
    }
    prevIsPlayingRef.current = isPlaying;
  }, [isPlaying, prefs.autoPauseRadioOnSpotify]);

  // #77 Sleep timer countdown
  const handleSelectSleepTimer = useCallback((mins: SleepTimerMinutes) => {
    setIsSleepMenuOpen(false);
    setSleepMinutes(mins);
    if (mins === 0) {
      setSleepEndsAt(null);
      setSleepRemainingMs(0);
    } else {
      const endsAt = Date.now() + mins * 60_000;
      setSleepEndsAt(endsAt);
      setSleepRemainingMs(mins * 60_000);
    }
  }, []);

  useEffect(() => {
    if (sleepEndsAt === null) return;
    const tick = () => {
      const rem = sleepEndsAt - Date.now();
      if (rem <= 0) {
        setSleepEndsAt(null);
        setSleepMinutes(0);
        setSleepRemainingMs(0);
        if (isPlayingRef.current) {
          void handleTogglePlayRef.current();
        }
      } else {
        setSleepRemainingMs(rem);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepEndsAt]);

  // #78 Media Session API integration
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    if (typeof MediaMetadata !== "undefined") {
      try {
        ms.metadata = new MediaMetadata({
          title: displayTrack.name,
          artist: displayTrack.artist,
          album: displayTrack.album,
          artwork: displayTrack.imageUrl
            ? [{ src: displayTrack.imageUrl, sizes: "300x300" }]
            : [],
        });
      } catch {
        // Ignore browsers rejecting metadata shape
      }
    }
    try {
      ms.playbackState = isPlaying ? "playing" : "paused";
    } catch {
      // Ignore unsupported playbackState
    }
  }, [displayTrack.name, displayTrack.artist, displayTrack.album, displayTrack.imageUrl, isPlaying]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const register = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Ignore unsupported action handlers
      }
    };
    register("play", () => {
      if (!isPlayingRef.current) void handleTogglePlayRef.current();
    });
    register("pause", () => {
      if (isPlayingRef.current) void handleTogglePlayRef.current();
    });
    register("previoustrack", () => handlePreviousRef.current());
    register("nexttrack", () => handleNextRef.current());
    return () => {
      register("play", null);
      register("pause", null);
      register("previoustrack", null);
      register("nexttrack", null);
    };
  }, []);

  // #75 Up-next queue derived from live Spotify SDK track_window
  const upcomingTracks = useMemo(
    () => state?.track_window?.next_tracks ?? [],
    [state]
  );

  const handleRefreshQueue = useCallback(async () => {
    setIsQueueRefreshing(true);
    try {
      if (isLinked) {
        await checkTokenStatus();
      }
    } finally {
      window.setTimeout(() => setIsQueueRefreshing(false), 350);
    }
  }, [checkTokenStatus, isLinked]);

  // #76 Synced lyrics fetch via public LRCLIB API on demand
  const lyricsTrackKey = `${displayTrack.name}::${displayTrack.artist}::${displayTrack.album}`;
  const fetchLyrics = useCallback(
    async (force = false, signal?: AbortSignal) => {
      if (!force) {
        const cached = lyricsCacheRef.current.get(lyricsTrackKey);
        if (cached) {
          setLyricsState(cached);
          return;
        }
      }
      const nonce = ++lyricsFetchNonceRef.current;
      setLyricsState({ synced: [], plain: null, status: "loading" });

      const params = new URLSearchParams({
        track_name: displayTrack.name,
        artist_name: displayTrack.artist,
      });
      if (displayTrack.album) params.set("album_name", displayTrack.album);
      if (displayTrack.durationMs > 0) {
        params.set("duration", String(Math.round(displayTrack.durationMs / 1000)));
      }

      try {
        const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
          signal,
          headers: { Accept: "application/json" },
        });
        if (nonce !== lyricsFetchNonceRef.current) return;
        if (res.status === 404) {
          const result: LyricsResult = {
            synced: [],
            plain: null,
            status: "not-found",
            message: "No lyrics found on LRCLIB for this track.",
          };
          lyricsCacheRef.current.set(lyricsTrackKey, result);
          setLyricsState(result);
          return;
        }
        if (!res.ok) {
          setLyricsState({
            synced: [],
            plain: null,
            status: "error",
            message: `LRCLIB returned status ${res.status}. Try again shortly.`,
          });
          return;
        }
        const data = (await res.json()) as {
          syncedLyrics?: string | null;
          plainLyrics?: string | null;
          instrumental?: boolean;
        };
        if (nonce !== lyricsFetchNonceRef.current) return;

        const synced = data.syncedLyrics ? parseLrc(data.syncedLyrics) : [];
        const plain = data.plainLyrics?.trim() || null;
        if (synced.length === 0 && !plain) {
          const result: LyricsResult = {
            synced: [],
            plain: null,
            status: "not-found",
            message: data.instrumental
              ? "Marked as instrumental on LRCLIB."
              : "No lyrics text available for this track.",
          };
          lyricsCacheRef.current.set(lyricsTrackKey, result);
          setLyricsState(result);
          return;
        }
        const result: LyricsResult = { synced, plain, status: "ready" };
        lyricsCacheRef.current.set(lyricsTrackKey, result);
        setLyricsState(result);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        if (nonce !== lyricsFetchNonceRef.current) return;
        setLyricsState({
          synced: [],
          plain: null,
          status: "error",
          message: "Couldn't reach LRCLIB right now. Check your connection and retry.",
        });
      }
    },
    [displayTrack.name, displayTrack.artist, displayTrack.album, displayTrack.durationMs, lyricsTrackKey]
  );

  useEffect(() => {
    if (!isLyricsOpen) return;
    const controller = new AbortController();
    void fetchLyrics(false, controller.signal);
    return () => controller.abort();
  }, [isLyricsOpen, fetchLyrics]);

  const activeLyricIndex = useMemo(() => {
    if (lyricsState.synced.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyricsState.synced.length; i++) {
      if (position >= lyricsState.synced[i].ms) idx = i;
      else break;
    }
    return idx;
  }, [lyricsState.synced, position]);

  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!isLyricsOpen || activeLyricIndex < 0) return;
    activeLyricRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [isLyricsOpen, activeLyricIndex]);

  const renderDeck = () => (
    <div className="flex flex-col justify-between space-y-4">
      {/* Top Deck Info */}
      <div className="flex items-center gap-4">
        <div className="w-[100px] sm:w-[120px] aspect-square shrink-0 border border-[#1C1C1A] bg-[#121210] overflow-hidden">
          {displayTrack.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={displayTrack.imageUrl}
              alt={displayTrack.album}
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[#5A5A55] text-[11px]">
              No art
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-music-accent">
              {isPlaying ? "Now streaming" : isLinked ? "Paused" : "Offline"}
            </span>
            {/* #80 Quick like / save button (local optimistic toggle) */}
            <div className="flex items-center gap-1.5 shrink-0">
              {likeNotice && (
                <span className="text-[10px] text-[#8A8A82]">{likeNotice}</span>
              )}
              <button
                type="button"
                onClick={handleToggleLike}
                aria-pressed={isTrackLiked}
                aria-label={isTrackLiked ? "Remove local save" : "Save track locally"}
                title={
                  isTrackLiked
                    ? "Saved locally · Spotify write scope isn't configured"
                    : "Save track locally (Spotify write scope isn't configured)"
                }
                className={`px-1.5 py-0.5 border text-[11px] flex items-center gap-1 cursor-pointer bg-transparent transition-colors ${
                  isTrackLiked
                    ? "border-music-accent text-music-accent"
                    : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
                }`}
              >
                <Heart
                  className="w-3.5 h-3.5"
                  fill={isTrackLiked ? "currentColor" : "none"}
                />
                <span className="hidden sm:inline text-[10px]">
                  {isTrackLiked ? "Saved" : "Save"}
                </span>
              </button>
            </div>
          </div>
          <PlayerTrackMeta
            name={displayTrack.name}
            album={displayTrack.album}
            links={profileLinks}
            onOpenProfile={onOpenProfile}
          />
        </div>
      </div>

      {playerStatus === "unlinked" && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 bg-[#141413] border border-[#22221E] text-[#8A8A82] text-[11px] font-mono">
          <span className="truncate">Spotify not linked · open Spotify modal</span>
        </div>
      )}

      {playerStatus === "error" && (
        <div className="flex items-center justify-between gap-2 px-2 py-1 bg-red-500/10 border border-red-500/30 text-[#FF6B6B] text-[11px] font-mono">
          <span className="truncate">{errorMessage || "Player Error"}</span>
          <button
            type="button"
            onClick={() => void checkTokenStatus()}
            className="px-2 py-0.5 border border-red-500/40 text-red-400 hover:text-[#EDEDE8] bg-transparent cursor-pointer font-mono shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Scrubber */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px] text-[#5A5A55] tabular-nums">
          <span>{msToClock(position)}</span>
          <span>{msToClock(displayTrack.durationMs)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={displayTrack.durationMs}
          value={position}
          onChange={(e) => handleSeek(Number(e.target.value))}
          className="w-full accent-[var(--music-accent)] cursor-pointer h-1.5 bg-[#1C1C1A]"
        />
      </div>

      {/* Transport, Context Selector & Volume Controls */}
      <div className="flex flex-wrap items-center justify-between pt-2 border-t border-[#161614] text-[12px] gap-2 relative">
        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={handlePrevious}
            className="px-2 py-0.5 border border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer select-none transition-colors"
          >
            Prev
          </button>

          <button
            type="button"
            onClick={() => void handleTogglePlay()}
            className={`px-2 py-0.5 border transition-colors cursor-pointer select-none ${isPlaying
                ? "border-music-accent text-music-accent hover:bg-music-accent/10 font-bold"
                : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
              } bg-transparent`}
          >
            {isPlaying ? "Pause" : "Play"}
          </button>

          <button
            type="button"
            onClick={handleNext}
            className="px-2 py-0.5 border border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer select-none transition-colors"
          >
            Next
          </button>

          <button
            type="button"
            onClick={() => void handleToggleShuffle()}
            className={`px-2 py-0.5 border transition-colors cursor-pointer select-none ${shuffle
                ? "border-music-accent text-music-accent font-bold"
                : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
              } bg-transparent`}
            title="Toggle Shuffle"
          >
            Shuffle
          </button>

          <button
            type="button"
            onClick={() => void handleCycleRepeat()}
            className={`px-2 py-0.5 border transition-colors cursor-pointer select-none ${repeatMode > 0
                ? "border-music-accent text-music-accent font-bold"
                : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
              } bg-transparent`}
            title="Cycle Repeat Mode"
          >
            {repeatLabel}
          </button>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3">
          {/* Playback Context Selector */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setIsContextSelectorOpen((prev) => !prev)}
              className="px-2 py-0.5 border border-[#22221E] text-music-accent hover:border-music-accent hover:bg-music-accent/10 bg-[#0E0E0D] cursor-pointer transition-colors flex items-center gap-1.5 font-mono max-w-[150px] sm:max-w-[200px] truncate text-[11px]"
              title="Select playback context (Auto Play or user playlist)"
            >
              <span className="truncate">
                {selectedContext.type === "auto"
                  ? "⚡ Auto Play"
                  : `♫ ${contextName || selectedContext.name}`}
              </span>
              <span className="text-[8px] text-[#6A6A64]">▲</span>
            </button>

            {isContextSelectorOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setIsContextSelectorOpen(false)}
                />
                <div className="absolute right-0 bottom-full mb-1 z-30 w-[280px] sm:w-[320px] bg-[#0E0E0D] border border-[#26261F] shadow-2xl py-1 max-h-[220px] overflow-y-auto scrollbar-hidden font-mono text-[11px]">
                  <div className="px-2.5 py-1 text-[#6A6A64] text-[10px] border-b border-[#1A1A18]">
                    Choose playback context
                  </div>

                  {/* Auto Play option */}
                  <button
                    type="button"
                    onClick={() => {
                      void selectContext({ type: "auto", name: "Recent Favorites" });
                      setIsContextSelectorOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between hover:bg-[#1A1A18] cursor-pointer transition-colors ${selectedContext.type === "auto" ? "text-music-accent font-bold bg-music-accent/5" : "text-[#EDEDE8]"
                      }`}
                  >
                    <div className="truncate">
                      <span>⚡ Auto Play</span>
                      <span className="text-[#6A6A64] ml-1.5 text-[10px]">Recent Favorites (Top 100)</span>
                    </div>
                    {selectedContext.type === "auto" && <span className="text-music-accent text-[10px]">Active</span>}
                  </button>

                  {/* Playlists section */}
                  {userPlaylists.length > 0 ? (
                    <>
                      <div className="px-2.5 py-1 text-[#6A6A64] text-[10px] border-t border-b border-[#1A1A18] mt-1">
                        Spotify playlists ({userPlaylists.length})
                      </div>
                      {userPlaylists.map((pl) => {
                        const isSelected = selectedContext.type === "playlist" && selectedContext.uri === pl.uri;
                        return (
                          <button
                            key={pl.id}
                            type="button"
                            onClick={() => {
                              void selectContext({ type: "playlist", name: pl.name, uri: pl.uri });
                              setIsContextSelectorOpen(false);
                            }}
                            className={`w-full text-left px-2.5 py-1.5 flex items-center justify-between hover:bg-[#1A1A18] cursor-pointer transition-colors ${isSelected ? "text-music-accent font-bold bg-music-accent/5" : "text-[#EDEDE8]"
                              }`}
                          >
                            <span className="truncate pr-2">
                              ♫ {pl.name}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0 text-[10px] text-[#6A6A64]">
                              <span>{pl.trackCount} tracks</span>
                              {isSelected && <span className="text-music-accent">Active</span>}
                            </div>
                          </button>
                        );
                      })}
                    </>
                  ) : (
                    <div className="px-2.5 py-2 text-[#5A5A55] text-[10px] border-t border-[#1A1A18] mt-1 text-center font-mono">
                      No Spotify playlists loaded
                    </div>
                  )}
                </div>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[#5A5A55] shrink-0 font-mono">
            <span className="">Vol</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => handleVolume(Number(e.target.value))}
              className="w-[50px] sm:w-[60px] accent-[var(--music-accent)] cursor-pointer h-1 bg-[#1C1C1A]"
            />
          </div>
        </div>
      </div>

      {/* QOL Utility Strip (#71, #74, #75, #76, #77) */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#161614] text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsQueueOpen((prev) => !prev)}
            aria-expanded={isQueueOpen}
            className={`px-2 py-0.5 border flex items-center gap-1.5 cursor-pointer bg-transparent transition-colors ${
              isQueueOpen
                ? "border-music-accent text-music-accent"
                : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>
              Queue{upcomingTracks.length > 0 ? ` (${upcomingTracks.length})` : ""}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsLyricsOpen((prev) => !prev)}
            aria-expanded={isLyricsOpen}
            className={`px-2 py-0.5 border flex items-center gap-1.5 cursor-pointer bg-transparent transition-colors ${
              isLyricsOpen
                ? "border-music-accent text-music-accent"
                : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
            }`}
          >
            <AlignLeft className="w-3.5 h-3.5" />
            <span>Lyrics</span>
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setIsSleepMenuOpen((prev) => !prev)}
              aria-expanded={isSleepMenuOpen}
              className={`px-2 py-0.5 border flex items-center gap-1.5 cursor-pointer bg-transparent transition-colors tabular-nums ${
                sleepEndsAt !== null
                  ? "border-music-accent text-music-accent"
                  : "border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
              }`}
              title="Player sleep timer"
            >
              <Timer className="w-3.5 h-3.5" />
              <span>
                {sleepEndsAt !== null
                  ? `Sleep ${formatCountdown(sleepRemainingMs)}`
                  : "Sleep"}
              </span>
            </button>

            {isSleepMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-20"
                  onClick={() => setIsSleepMenuOpen(false)}
                />
                <div className="absolute left-0 bottom-full mb-1 z-30 min-w-[130px] bg-[#0E0E0D] border border-[#26261F] shadow-2xl py-1 text-[11px]">
                  <div className="px-2.5 py-1 text-[#6A6A64] text-[10px] border-b border-[#1A1A18]">
                    Sleep timer
                  </div>
                  {SLEEP_TIMER_OPTIONS.map((mins) => {
                    const active = sleepMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => handleSelectSleepTimer(mins)}
                        className={`w-full text-left px-2.5 py-1 flex items-center justify-between hover:bg-[#1A1A18] cursor-pointer transition-colors ${
                          active ? "text-music-accent font-bold" : "text-[#EDEDE8]"
                        }`}
                      >
                        <span>{mins === 0 ? "Off" : `${mins}m`}</span>
                        {active && <span className="text-[10px]">Active</span>}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              updatePrefs({ autoPauseRadioOnSpotify: !prefs.autoPauseRadioOnSpotify })
            }
            aria-pressed={prefs.autoPauseRadioOnSpotify}
            title="Automatically pause ambient radio when Spotify starts playing"
            className={`px-2 py-0.5 border flex items-center gap-1 cursor-pointer bg-transparent transition-colors text-[10px] ${
              prefs.autoPauseRadioOnSpotify
                ? "border-music-accent/60 text-music-accent"
                : "border-[#22221E] text-[#6A6A64] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            <span>Auto-pause radio</span>
          </button>

          <button
            type="button"
            onClick={() => updatePrefs({ dynamicArtworkTint: !prefs.dynamicArtworkTint })}
            aria-pressed={prefs.dynamicArtworkTint}
            title="Toggle ambient glow derived from album artwork"
            className={`px-2 py-0.5 border cursor-pointer bg-transparent transition-colors text-[10px] ${
              prefs.dynamicArtworkTint
                ? "border-music-accent/60 text-music-accent"
                : "border-[#22221E] text-[#6A6A64] hover:text-[#EDEDE8] hover:border-[#3A3A32]"
            }`}
          >
            Art tint
          </button>
        </div>
      </div>

      {/* #75 Up-next queue drawer */}
      {isQueueOpen && (
        <div className="border border-[#1C1C1A] bg-[#0B0B0A]/90 p-3 space-y-2 text-[11px]">
          <div className="flex items-center justify-between border-b border-[#1A1A18] pb-1.5">
            <span className="text-[#EDEDE8] font-medium">Up next</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleRefreshQueue()}
                className="px-1.5 py-0.5 border border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] bg-transparent cursor-pointer flex items-center gap-1 text-[10px]"
                title="Refresh queue state"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isQueueRefreshing ? "animate-spin" : ""}`}
                />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => setIsQueueOpen(false)}
                aria-label="Close queue drawer"
                className="p-0.5 text-[#6A6A64] hover:text-[#EDEDE8] bg-transparent border-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {upcomingTracks.length > 0 ? (
            <ul className="space-y-1.5 max-h-[180px] overflow-y-auto scrollbar-hidden">
              {upcomingTracks.map((tr, i) => (
                <li
                  key={`${tr.id ?? tr.uri ?? tr.name}-${i}`}
                  className="flex items-center justify-between gap-2 px-1.5 py-1 hover:bg-[#141412] transition-colors"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-[10px] text-[#5A5A55] tabular-nums w-4 shrink-0">
                      {i + 1}
                    </span>
                    {tr.album?.images?.[0]?.url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={tr.album.images[0].url}
                        alt={tr.album.name || tr.name}
                        className="w-7 h-7 object-cover shrink-0 border border-[#1C1C1A]"
                      />
                    ) : (
                      <div className="w-7 h-7 bg-[#141412] border border-[#1C1C1A] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-[#EDEDE8]">{tr.name}</div>
                      <div className="truncate text-[10px] text-[#6A6A64]">
                        {tr.artists?.map((a) => a.name).join(", ")}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] text-[#5A5A55] tabular-nums shrink-0">
                    {formatDurationMs(tr.duration_ms ?? 0)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-3 text-center space-y-1 text-[#6A6A64]">
              <p className="text-[#8A8A82]">Up-next queue isn&apos;t available right now.</p>
              <p className="text-[10px]">
                {isLinked
                  ? "No live Spotify queue endpoint is connected; start playback to preview upcoming tracks."
                  : "Link Spotify and start live playback to inspect the upcoming queue."}
              </p>
            </div>
          )}
        </div>
      )}

      {/* #76 Synced lyrics drawer (LRCLIB) */}
      {isLyricsOpen && (
        <div className="border border-[#1C1C1A] bg-[#0B0B0A]/90 p-3 space-y-2 text-[11px]">
          <div className="flex items-center justify-between border-b border-[#1A1A18] pb-1.5">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[#EDEDE8] font-medium">Lyrics</span>
              <span className="text-[10px] text-[#5A5A55] truncate">
                LRCLIB · {displayTrack.name}
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void fetchLyrics(true)}
                className="px-1.5 py-0.5 border border-[#22221E] text-[#8A8A82] hover:text-[#EDEDE8] bg-transparent cursor-pointer flex items-center gap-1 text-[10px]"
                title="Refetch lyrics from LRCLIB"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${lyricsState.status === "loading" ? "animate-spin" : ""}`}
                />
                <span>Retry</span>
              </button>
              <button
                type="button"
                onClick={() => setIsLyricsOpen(false)}
                aria-label="Close lyrics drawer"
                className="p-0.5 text-[#6A6A64] hover:text-[#EDEDE8] bg-transparent border-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {lyricsState.status === "loading" && (
            <div className="py-6 flex items-center justify-center gap-2 text-[#8A8A82]">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Fetching lyrics from LRCLIB…</span>
            </div>
          )}

          {lyricsState.status === "ready" && lyricsState.synced.length > 0 && (
            <div className="max-h-[220px] overflow-y-auto scrollbar-hidden space-y-1 pr-1">
              {lyricsState.synced.map((line, idx) => {
                const isActive = idx === activeLyricIndex;
                return (
                  <button
                    key={`${line.ms}-${idx}`}
                    ref={isActive ? activeLyricRef : undefined}
                    type="button"
                    onClick={() => handleSeek(line.ms)}
                    className={`w-full text-left px-2 py-1 flex items-baseline gap-2.5 bg-transparent border-0 cursor-pointer transition-colors ${
                      isActive
                        ? "text-music-accent font-medium bg-music-accent/5"
                        : "text-[#8A8A82] hover:text-[#EDEDE8]"
                    }`}
                  >
                    <span className="text-[10px] text-[#5A5A55] tabular-nums shrink-0">
                      {formatDurationMs(line.ms)}
                    </span>
                    <span className="leading-snug">{line.text}</span>
                  </button>
                );
              })}
            </div>
          )}

          {lyricsState.status === "ready" &&
            lyricsState.synced.length === 0 &&
            lyricsState.plain && (
              <pre className="max-h-[220px] overflow-y-auto scrollbar-hidden whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-[#C4C4BC]">
                {lyricsState.plain}
              </pre>
            )}

          {(lyricsState.status === "not-found" || lyricsState.status === "error") && (
            <div className="py-4 text-center text-[#8A8A82] space-y-1">
              <p>{lyricsState.message || "Lyrics aren't available for this track."}</p>
              <p className="text-[10px] text-[#5A5A55]">
                Source: public LRCLIB catalog.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );

  const showArtTint = prefs.dynamicArtworkTint && Boolean(displayTrack.imageUrl);

  return (
    <section aria-label="Live player" className="relative space-y-3 font-mono">
      {/* #74 Dynamic artwork tint ambient glow */}
      {showArtTint && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-4 -z-10 overflow-hidden"
        >
          <div
            className="w-full h-full bg-cover bg-center blur-3xl scale-125 opacity-25 transition-opacity duration-500"
            style={{ backgroundImage: `url("${displayTrack.imageUrl}")` }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 45%, transparent 0%, rgba(8,8,8,0.88) 78%)",
            }}
          />
        </div>
      )}

      {/* Top Section: Spectrum Stage - Hidden on mobile (< 768px) */}
      <div className="relative hidden md:block border border-[#1C1C1A] bg-[#080808]/95 p-3 sm:p-4 select-none overflow-hidden">
        {showArtTint && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-cover bg-center blur-3xl scale-150 opacity-15"
            style={{ backgroundImage: `url("${displayTrack.imageUrl}")` }}
          />
        )}
        <div className="relative flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5A5A55] mb-2">
          <div className="flex items-center gap-3 flex-wrap">
            <span>Spectrum visualizer · 32 bands</span>
            {/* #72 Spectrum preset selector strip */}
            <div
              role="group"
              aria-label="Spectrum visualizer preset"
              className="flex items-center border border-[#1C1C1A] bg-[#0B0B0A]"
            >
              {SPECTRUM_PRESETS.map((p) => {
                const active = prefs.spectrumPreset === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updatePrefs({ spectrumPreset: p.id })}
                    aria-pressed={active}
                    className={`px-2 py-0.5 text-[10px] border-0 cursor-pointer transition-colors ${
                      active
                        ? "bg-music-accent/15 text-music-accent"
                        : "bg-transparent text-[#6A6A64] hover:text-[#EDEDE8]"
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
            {/* #73 Peak-hold caps toggle */}
            <button
              type="button"
              onClick={() => updatePrefs({ spectrumPeakHold: !prefs.spectrumPeakHold })}
              aria-pressed={prefs.spectrumPeakHold}
              className={`px-2 py-0.5 text-[10px] border cursor-pointer bg-transparent transition-colors ${
                prefs.spectrumPeakHold
                  ? "border-music-accent/60 text-music-accent"
                  : "border-[#1C1C1A] text-[#6A6A64] hover:text-[#EDEDE8]"
              }`}
              title="Toggle peak-hold caps"
            >
              Peak hold
            </button>
          </div>
          <button
            type="button"
            onClick={toggleSourceMode}
            className="font-mono text-[11px] bg-transparent border-0 cursor-pointer p-0 text-music-accent hover:text-[#EDEDE8] focus-visible:outline-none focus-visible:text-music-accent transition-colors"
            title="Click to toggle visualizer audio source (synthetic oscillator vs live hardware audio)"
          >
            {sourceMode === "live" ? "Live audio" : "Synthetic"}
          </button>
        </div>
        <div className="relative">
          <SpectrumCanvas
            trackKey={displayTrack.name}
            isLive={isPlaying}
            accentColor={config.accentColor}
            sourceMode={sourceMode}
            onToggleSource={toggleSourceMode}
            preset={prefs.spectrumPreset}
            peakHold={prefs.spectrumPeakHold}
            heightClass="h-[140px] sm:h-[180px] md:h-[220px]"
          />
        </div>
      </div>

      {/* Bottom Section: Deck & Transport Console */}
      <div className="relative border border-[#1C1C1A] bg-[#080808]/95 p-4 sm:p-5 select-none font-mono overflow-hidden">
        {showArtTint && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-cover bg-center blur-3xl scale-150 opacity-15"
            style={{ backgroundImage: `url("${displayTrack.imageUrl}")` }}
          />
        )}
        <div className="relative">{renderDeck()}</div>
      </div>
    </section>
  );
};
