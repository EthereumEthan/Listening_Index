"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { RadioStation } from "@/lib/atlas-types";
import { useConfig } from "@/context/ConfigContext";
import { normalizeThemeId, type ThemeId } from "@/lib/themes";
import {
  DEFAULT_RADIO_VOLUME,
  RADIO_AUTO_THEME_STORAGE_KEY,
  RADIO_VOLUME_STORAGE_KEY,
  clampRadioVolume,
  getNextPlayableIndex,
  getThemeRadioPreset,
  getThemeRadioTags,
} from "@/lib/theme-radio";

type AudioStatus = "idle" | "loading" | "playing" | "error";

const MAX_AUTO_FALLBACKS = 3;

export const HeaderRadioPlayer: React.FC = () => {
  const { config } = useConfig();
  const activeThemeId = normalizeThemeId(config.theme);
  const preset = getThemeRadioPreset(activeThemeId);

  const [isOpen, setIsOpen] = useState(false);
  const [autoFollowTheme, setAutoFollowTheme] = useState(true);
  const [tunedThemeId, setTunedThemeId] = useState<ThemeId>(activeThemeId);
  const [stations, setStations] = useState<RadioStation[]>([]);
  const [matchedTag, setMatchedTag] = useState<string>(preset.primaryTag);
  const [isLoadingStations, setIsLoadingStations] = useState(false);
  const [directoryError, setDirectoryError] = useState<string | null>(null);
  const [activeStation, setActiveStation] = useState<RadioStation | null>(null);
  const [audioStatus, setAudioStatus] = useState<AudioStatus>("idle");
  const [volume, setVolume] = useState<number>(DEFAULT_RADIO_VOLUME);
  const [isMuted, setIsMuted] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stationCacheRef = useRef<Map<ThemeId, { stations: RadioStation[]; tag: string }>>(new Map());
  const requestSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const autoRetriesRef = useRef(0);
  const hasInteractedRef = useRef(false);
  const prevThemeRef = useRef<ThemeId>(activeThemeId);

  const stationsRef = useRef<RadioStation[]>([]);
  const activeStationRef = useRef<RadioStation | null>(null);
  const audioStatusRef = useRef<AudioStatus>("idle");
  const tunedThemeRef = useRef<ThemeId>(activeThemeId);
  const isOpenRef = useRef(false);

  useEffect(() => {
    stationsRef.current = stations;
  }, [stations]);

  useEffect(() => {
    activeStationRef.current = activeStation;
  }, [activeStation]);

  useEffect(() => {
    audioStatusRef.current = audioStatus;
  }, [audioStatus]);

  useEffect(() => {
    tunedThemeRef.current = tunedThemeId;
  }, [tunedThemeId]);

  useEffect(() => {
    isOpenRef.current = isOpen;
  }, [isOpen]);

  const activePreset = getThemeRadioPreset(tunedThemeId);

  // Restore persisted volume and auto-switch preference
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const savedVolume = localStorage.getItem(RADIO_VOLUME_STORAGE_KEY);
      if (savedVolume !== null) {
        const parsed = Number(savedVolume);
        if (Number.isFinite(parsed)) {
          setVolume(clampRadioVolume(parsed));
        }
      }
      const savedAuto = localStorage.getItem(RADIO_AUTO_THEME_STORAGE_KEY);
      if (savedAuto === "false") {
        setAutoFollowTheme(false);
      }
    } catch {
      // Ignore storage access errors
    }
  }, []);

  // Sync volume & mute to audio element
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = isMuted ? 0 : volume;
  }, [volume, isMuted]);

  // Close popover on outside click or Escape
  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen]);

  // Cleanup audio and in-flight requests on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      fetchAbortRef.current?.abort();
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };
  }, []);

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    setActiveStation(null);
    setAudioStatus("idle");
    autoRetriesRef.current = 0;
  }, []);

  const playStation = useCallback((station: RadioStation, resetRetries = false) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (resetRetries) {
      autoRetriesRef.current = 0;
    }
    hasInteractedRef.current = true;
    setDirectoryError(null);
    setActiveStation(station);
    setAudioStatus("loading");
    audio.src = station.url;
    audio.volume = isMuted ? 0 : volume;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch((err: unknown) => {
        // Ignore aborts triggered by rapid station switching
        if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
          return;
        }
        if (activeStationRef.current?.stationuuid !== station.stationuuid) {
          return;
        }
        failedIdsRef.current.add(station.stationuuid);
        if (autoRetriesRef.current < MAX_AUTO_FALLBACKS) {
          const list = stationsRef.current;
          const idx = list.findIndex((s) => s.stationuuid === station.stationuuid);
          const nextIdx = getNextPlayableIndex(list, idx, failedIdsRef.current);
          if (nextIdx >= 0) {
            autoRetriesRef.current += 1;
            playStation(list[nextIdx]);
            return;
          }
        }
        setAudioStatus("error");
      });
    }
  }, [isMuted, volume]);

  const handleAudioError = useCallback(() => {
    const current = activeStationRef.current;
    if (!current || audioStatusRef.current === "idle") return;
    failedIdsRef.current.add(current.stationuuid);
    if (autoRetriesRef.current < MAX_AUTO_FALLBACKS) {
      const list = stationsRef.current;
      const idx = list.findIndex((s) => s.stationuuid === current.stationuuid);
      const nextIdx = getNextPlayableIndex(list, idx, failedIdsRef.current);
      if (nextIdx >= 0) {
        autoRetriesRef.current += 1;
        playStation(list[nextIdx]);
        return;
      }
    }
    setAudioStatus("error");
  }, [playStation]);

  const fetchThemeStations = useCallback(
    async (
      themeId: ThemeId,
      options?: { force?: boolean; autoplay?: boolean }
    ): Promise<RadioStation[]> => {
      const force = options?.force ?? false;
      const autoplay = options?.autoplay ?? false;

      if (!force) {
        const cached = stationCacheRef.current.get(themeId);
        if (cached && cached.stations.length > 0) {
          setTunedThemeId(themeId);
          setStations(cached.stations);
          setMatchedTag(cached.tag);
          setDirectoryError(null);
          if (autoplay) {
            failedIdsRef.current.clear();
            playStation(cached.stations[0], true);
          }
          return cached.stations;
        }
      }

      fetchAbortRef.current?.abort();
      const controller = new AbortController();
      fetchAbortRef.current = controller;
      const seq = (requestSeqRef.current += 1);

      setTunedThemeId(themeId);
      setIsLoadingStations(true);
      setDirectoryError(null);
      if (force) {
        setStations([]);
      }

      const tags = getThemeRadioTags(themeId);
      try {
        for (const tag of tags) {
          const res = await fetch(
            `/api/listening/radio?tag=${encodeURIComponent(tag)}`,
            { signal: controller.signal }
          );
          if (seq !== requestSeqRef.current) return [];
          if (!res.ok) continue;
          const data = (await res.json()) as { stations?: RadioStation[]; error?: string };
          const list = Array.isArray(data?.stations) ? data.stations : [];
          if (list.length > 0) {
            stationCacheRef.current.set(themeId, { stations: list, tag });
            setStations(list);
            setMatchedTag(tag);
            setDirectoryError(null);
            if (autoplay) {
              failedIdsRef.current.clear();
              playStation(list[0], true);
            }
            return list;
          }
        }
        if (seq !== requestSeqRef.current) return [];
        setStations([]);
        setDirectoryError("No live stations found for this mood.");
        if (autoplay) {
          setAudioStatus("error");
        }
        return [];
      } catch (err: unknown) {
        if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
          return [];
        }
        if (seq !== requestSeqRef.current) return [];
        setDirectoryError("Radio directory unavailable right now.");
        if (autoplay) {
          setAudioStatus("error");
        }
        return [];
      } finally {
        if (seq === requestSeqRef.current) {
          setIsLoadingStations(false);
        }
      }
    },
    [playStation]
  );

  // Follow theme switches automatically when enabled
  useEffect(() => {
    if (prevThemeRef.current === activeThemeId) return;
    prevThemeRef.current = activeThemeId;

    if (!autoFollowTheme) return;

    const wasActive =
      audioStatusRef.current === "playing" || audioStatusRef.current === "loading";
    failedIdsRef.current.clear();
    autoRetriesRef.current = 0;
    setTunedThemeId(activeThemeId);
    setMatchedTag(getThemeRadioPreset(activeThemeId).primaryTag);
    setDirectoryError(null);

    if (wasActive) {
      void fetchThemeStations(activeThemeId, { autoplay: true });
    } else if (isOpenRef.current || hasInteractedRef.current) {
      void fetchThemeStations(activeThemeId, { autoplay: false });
    } else {
      setStations([]);
      setActiveStation(null);
    }
  }, [activeThemeId, autoFollowTheme, fetchThemeStations]);

  const handleTogglePlay = () => {
    if (audioStatus === "playing" || audioStatus === "loading") {
      stopPlayback();
      return;
    }

    if (activeStation && audioStatus === "error") {
      failedIdsRef.current.clear();
      playStation(activeStation, true);
      return;
    }

    if (stations.length > 0 && tunedThemeId === activeThemeId) {
      failedIdsRef.current.clear();
      const target = activeStation ?? stations[0];
      playStation(target, true);
      return;
    }

    const targetTheme = autoFollowTheme ? activeThemeId : tunedThemeId;
    void fetchThemeStations(targetTheme, { autoplay: true });
  };

  const handleNextStation = async () => {
    const targetTheme = autoFollowTheme ? activeThemeId : tunedThemeId;
    let list = stationsRef.current;
    if (list.length === 0 || (autoFollowTheme && tunedThemeRef.current !== activeThemeId)) {
      list = await fetchThemeStations(targetTheme, { autoplay: false });
    }
    if (list.length === 0) return;

    const currentIdx = activeStationRef.current
      ? list.findIndex((s) => s.stationuuid === activeStationRef.current?.stationuuid)
      : -1;
    let nextIdx = getNextPlayableIndex(list, currentIdx, failedIdsRef.current);
    if (nextIdx < 0) {
      failedIdsRef.current.clear();
      nextIdx = getNextPlayableIndex(list, currentIdx, failedIdsRef.current);
    }
    if (nextIdx >= 0) {
      playStation(list[nextIdx], true);
    }
  };

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    if (nextOpen) {
      hasInteractedRef.current = true;
      const targetTheme = autoFollowTheme ? activeThemeId : tunedThemeId;
      if (stations.length === 0 || (autoFollowTheme && tunedThemeId !== activeThemeId)) {
        void fetchThemeStations(targetTheme, { autoplay: false });
      }
    }
  };

  const handleToggleAutoFollow = () => {
    const next = !autoFollowTheme;
    setAutoFollowTheme(next);
    try {
      localStorage.setItem(RADIO_AUTO_THEME_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
    if (next && tunedThemeId !== activeThemeId) {
      const wasActive = audioStatus === "playing" || audioStatus === "loading";
      void fetchThemeStations(activeThemeId, { autoplay: wasActive });
    }
  };

  const handleVolumeChange = (nextRaw: number) => {
    const next = clampRadioVolume(nextRaw);
    setVolume(next);
    if (next > 0 && isMuted) {
      setIsMuted(false);
    }
    try {
      localStorage.setItem(RADIO_VOLUME_STORAGE_KEY, String(next));
    } catch {
      // Ignore storage errors
    }
  };

  const isStreaming = audioStatus === "playing" || audioStatus === "loading";
  const pillLabel =
    audioStatus === "loading"
      ? "Tuning…"
      : audioStatus === "error"
        ? "Stream offline"
        : activeStation
          ? activeStation.name
          : activePreset.label;

  return (
    <div ref={containerRef} className="relative flex items-center shrink-0">
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => {
          autoRetriesRef.current = 0;
          setAudioStatus("playing");
        }}
        onWaiting={() => {
          if (audioStatusRef.current === "playing") {
            setAudioStatus("loading");
          }
        }}
        onError={handleAudioError}
      />

      {/* Docked mini radio pill */}
      <div
        className={`header-radio-pill inline-flex items-center border transition-colors ${
          isStreaming
            ? "border-music-accent bg-[var(--surface-inset)]"
            : "border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-hover)]"
        }`}
        style={{ borderRadius: "var(--theme-radius)" }}
      >
        <button
          type="button"
          onClick={handleTogglePlay}
          aria-label={isStreaming ? "Stop live radio" : `Play ${activePreset.label} radio`}
          title={isStreaming ? "Stop live radio" : `Play ${activePreset.label} radio`}
          className={`press focus-ring inline-flex items-center justify-center w-7 h-7 bg-transparent border-0 cursor-pointer shrink-0 motion-hover ${
            isStreaming
              ? "text-music-accent"
              : "text-[var(--text-muted)] hover:text-music-accent"
          }`}
        >
          {audioStatus === "loading" ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : audioStatus === "playing" ? (
            <Square className="w-3.5 h-3.5 fill-current" />
          ) : (
            <Play className="w-3.5 h-3.5 fill-current" />
          )}
        </button>

        <button
          type="button"
          onClick={handleToggleOpen}
          aria-expanded={isOpen}
          aria-label="Open theme radio stations"
          title={`${activePreset.label} · ${matchedTag}`}
          className="press focus-ring inline-flex items-center gap-1.5 h-7 px-1.5 sm:px-2 bg-transparent border-0 border-l border-[var(--border-subtle)] cursor-pointer text-left motion-hover min-w-0"
        >
          {audioStatus === "playing" ? (
            <span className="radio-eq inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
              <span className="radio-eq-bar bg-music-accent" />
              <span className="radio-eq-bar bg-music-accent" />
              <span className="radio-eq-bar bg-music-accent" />
            </span>
          ) : (
            <Radio
              className={`w-3.5 h-3.5 shrink-0 ${
                audioStatus === "error" ? "text-[#FF6B6B]" : "text-music-accent"
              }`}
            />
          )}
          <span className="hidden sm:inline font-mono text-[11px] text-[var(--foreground)] truncate max-w-[140px] md:max-w-[190px]">
            {pillLabel}
          </span>
          <ChevronDown
            className={`hidden sm:inline w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0 transition-transform ${
              isOpen ? "rotate-180" : ""
            }`}
          />
        </button>

        <button
          type="button"
          onClick={() => void handleNextStation()}
          aria-label="Next radio station"
          title="Next station"
          className="press focus-ring hidden sm:inline-flex items-center justify-center w-7 h-7 bg-transparent border-0 border-l border-[var(--border-subtle)] text-[var(--text-subtle)] hover:text-[var(--foreground)] cursor-pointer shrink-0 motion-hover"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Station switcher popover */}
      {isOpen && (
        <div
          role="region"
          aria-label="Theme-matched live radio"
          className="header-radio-popover absolute right-0 sm:left-1/2 sm:-translate-x-1/2 sm:right-auto top-[calc(100%+8px)] z-50 w-[280px] sm:w-[320px] border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl overflow-hidden"
          style={{
            borderRadius: "var(--theme-radius)",
            backdropFilter: "blur(14px) saturate(140%)",
            WebkitBackdropFilter: "blur(14px) saturate(140%)",
          }}
        >
          {/* Header */}
          <div className="px-3 py-2.5 border-b border-[var(--border-subtle)] flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-[var(--foreground)]">
                <Radio className="w-3.5 h-3.5 text-music-accent shrink-0" />
                <span className="truncate">{activePreset.label}</span>
                <span className="text-[10px] text-music-accent shrink-0">· {matchedTag}</span>
              </div>
              <div className="font-mono text-[10px] text-[var(--text-subtle)] truncate mt-0.5">
                {activePreset.subtitle}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                failedIdsRef.current.clear();
                void fetchThemeStations(autoFollowTheme ? activeThemeId : tunedThemeId, {
                  force: true,
                  autoplay: isStreaming,
                });
              }}
              aria-label="Refresh stations"
              title="Refresh stations"
              className="press focus-ring p-1 border border-[var(--border)] text-[var(--text-subtle)] hover:text-[var(--foreground)] hover:border-[var(--border-hover)] bg-transparent cursor-pointer shrink-0 motion-hover"
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingStations ? "animate-spin" : ""}`} />
            </button>
          </div>

          {/* Theme follow toggle */}
          <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between gap-2 bg-[var(--surface-inset)]">
            <span className="font-mono text-[10px] text-[var(--text-muted)]">
              Auto-switch with theme
            </span>
            <button
              type="button"
              onClick={handleToggleAutoFollow}
              aria-pressed={autoFollowTheme}
              className={`press focus-ring font-mono text-[10px] px-2 py-0.5 border cursor-pointer motion-hover ${
                autoFollowTheme
                  ? "border-music-accent text-music-accent bg-transparent"
                  : "border-[var(--border)] text-[var(--text-subtle)] bg-transparent"
              }`}
              style={{ borderRadius: "var(--theme-radius)" }}
            >
              {autoFollowTheme ? "On" : "Off"}
            </button>
          </div>

          {/* Stations list */}
          <div className="max-h-[216px] overflow-y-auto p-1.5 space-y-1">
            {isLoadingStations ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[42px] bg-[var(--surface-skeleton)] animate-pulse"
                  style={{ borderRadius: "var(--theme-radius)" }}
                />
              ))
            ) : stations.length > 0 ? (
              stations.map((station) => {
                const isCurrent = activeStation?.stationuuid === station.stationuuid;
                const isThisPlaying = isCurrent && audioStatus === "playing";
                const isThisLoading = isCurrent && audioStatus === "loading";
                return (
                  <button
                    key={station.stationuuid}
                    type="button"
                    onClick={() => {
                      if (isCurrent && (audioStatus === "playing" || audioStatus === "loading")) {
                        stopPlayback();
                      } else {
                        failedIdsRef.current.delete(station.stationuuid);
                        playStation(station, true);
                      }
                    }}
                    className={`w-full text-left px-2.5 py-1.5 border flex items-center justify-between gap-2 cursor-pointer motion-hover focus-ring ${
                      isCurrent
                        ? "border-music-accent bg-[var(--surface-inset)]"
                        : "border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-inset)]/70 bg-transparent"
                    }`}
                    style={{ borderRadius: "var(--theme-radius)" }}
                  >
                    <div className="min-w-0">
                      <div className="font-sans text-[12px] text-[var(--foreground)] truncate leading-snug">
                        {station.name}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--text-faint)] truncate">
                        {station.countrycode || station.country}
                        {station.bitrate ? ` · ${station.bitrate}k` : ""}
                        {station.codec ? ` · ${station.codec}` : ""}
                      </div>
                    </div>
                    <span className="shrink-0 text-music-accent">
                      {isThisLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : isThisPlaying ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <Play className="w-3.5 h-3.5 text-[var(--text-subtle)]" />
                      )}
                    </span>
                  </button>
                );
              })
            ) : (
              <div className="font-mono text-[10px] text-[var(--text-subtle)] text-center py-5 px-3">
                {directoryError || "No stations loaded yet."}
              </div>
            )}
          </div>

          {/* Volume + Attribution footer */}
          <div className="px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface-inset)] flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              aria-label={isMuted ? "Unmute radio" : "Mute radio"}
              className="press focus-ring p-1 bg-transparent border-0 text-[var(--text-muted)] hover:text-[var(--foreground)] cursor-pointer shrink-0"
            >
              {isMuted || volume === 0 ? (
                <VolumeX className="w-3.5 h-3.5" />
              ) : (
                <Volume2 className="w-3.5 h-3.5" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={isMuted ? 0 : volume}
              onChange={(e) => handleVolumeChange(Number(e.target.value))}
              aria-label="Radio volume"
              className="flex-1 h-1 accent-[var(--music-accent)] cursor-pointer"
            />
            <span className="font-mono text-[10px] text-[var(--text-faint)] shrink-0">
              Radio Browser
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
