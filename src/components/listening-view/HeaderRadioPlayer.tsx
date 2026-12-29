"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  Clock,
  Loader2,
  Play,
  Plus,
  Radio,
  RefreshCw,
  SkipForward,
  Square,
  Star,
  Trash2,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { RadioStation } from "@/lib/atlas-types";
import { useConfig } from "@/context/ConfigContext";
import { useQolPrefs, type CustomRadioStation } from "@/lib/qol-prefs";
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
type SleepPresetMinutes = 0 | 15 | 30 | 60;

const MAX_AUTO_FALLBACKS = 3;
const MAX_CUSTOM_STATIONS = 10;
const SLEEP_PRESETS: SleepPresetMinutes[] = [0, 15, 30, 60];
const STATIC_EQ_HEIGHTS: [number, number, number, number] = [5, 9, 7, 4];
const MUTED_EQ_HEIGHTS: [number, number, number, number] = [2, 2, 2, 2];

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function isValidStreamUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function customToRadioStation(custom: CustomRadioStation): RadioStation {
  return {
    stationuuid: custom.id,
    name: custom.name,
    url: custom.url,
    country: "Custom",
    countrycode: "CUSTOM",
    tags: custom.tag?.trim() || "custom",
    bitrate: 0,
    codec: "",
  };
}

export const HeaderRadioPlayer: React.FC = () => {
  const { config } = useConfig();
  const [prefs, updatePrefs] = useQolPrefs();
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

  // QOL #65: sleep timer
  const [sleepMinutes, setSleepMinutes] = useState<SleepPresetMinutes>(0);
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  // QOL #66: live stream / ICY metadata readout
  const [icyTitle, setIcyTitle] = useState<string | null>(null);
  const [icyFallbackNote, setIcyFallbackNote] = useState<string | null>(null);

  // QOL #69: custom station form
  const [showAddForm, setShowAddForm] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customUrl, setCustomUrl] = useState("");
  const [customTag, setCustomTag] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);

  // QOL #70: reactive mini equalizer respecting prefers-reduced-motion
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [eqHeights, setEqHeights] = useState<[number, number, number, number]>(STATIC_EQ_HEIGHTS);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const stationCacheRef = useRef<Map<ThemeId, { stations: RadioStation[]; tag: string }>>(new Map());
  const requestSeqRef = useRef(0);
  const fetchAbortRef = useRef<AbortController | null>(null);
  const metadataAbortRef = useRef<AbortController | null>(null);
  const fadeRafRef = useRef<number | null>(null);
  const playbackSeqRef = useRef(0);
  const failedIdsRef = useRef<Set<string>>(new Set());
  const autoRetriesRef = useRef(0);
  const hasInteractedRef = useRef(false);
  const prevThemeRef = useRef<ThemeId>(activeThemeId);

  const displayStationsRef = useRef<RadioStation[]>([]);
  const activeStationRef = useRef<RadioStation | null>(null);
  const audioStatusRef = useRef<AudioStatus>("idle");
  const tunedThemeRef = useRef<ThemeId>(activeThemeId);
  const isOpenRef = useRef(false);
  const volumeRef = useRef<number>(DEFAULT_RADIO_VOLUME);
  const isMutedRef = useRef(false);
  const prefsRef = useRef(prefs);
  const handleNextStationRef = useRef<() => Promise<void>>(async () => {});

  // QOL #64 + #69: merge custom stations + directory stations, pinning favorites to top
  const favoriteSet = useMemo(() => new Set(prefs.favoriteRadioIds), [prefs.favoriteRadioIds]);
  const customStationIds = useMemo(
    () => new Set(prefs.customRadioStations.map((c) => c.id)),
    [prefs.customRadioStations]
  );

  const displayStations = useMemo(() => {
    const seen = new Set<string>();
    const combined: RadioStation[] = [];
    for (const c of prefs.customRadioStations) {
      if (!seen.has(c.id)) {
        seen.add(c.id);
        combined.push(customToRadioStation(c));
      }
    }
    for (const s of stations) {
      if (!seen.has(s.stationuuid)) {
        seen.add(s.stationuuid);
        combined.push(s);
      }
    }
    const tier = (station: RadioStation): number => {
      if (favoriteSet.has(station.stationuuid)) return 0;
      if (customStationIds.has(station.stationuuid)) return 1;
      return 2;
    };
    return combined
      .map((station, index) => ({ station, index, rank: tier(station) }))
      .sort((a, b) => a.rank - b.rank || a.index - b.index)
      .map((entry) => entry.station);
  }, [prefs.customRadioStations, stations, favoriteSet, customStationIds]);

  useEffect(() => {
    displayStationsRef.current = displayStations;
  }, [displayStations]);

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

  useEffect(() => {
    volumeRef.current = volume;
  }, [volume]);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const activePreset = getThemeRadioPreset(tunedThemeId);

  // Detect prefers-reduced-motion for equalizer animation
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setPrefersReducedMotion(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  // QOL #70: smooth volume-reactive mini equalizer bars while playing
  useEffect(() => {
    if (audioStatus !== "playing") {
      setEqHeights(STATIC_EQ_HEIGHTS);
      return;
    }
    const effectiveVol = isMuted ? 0 : volume;
    if (effectiveVol <= 0) {
      setEqHeights(MUTED_EQ_HEIGHTS);
      return;
    }
    if (prefersReducedMotion) {
      const scaled = (h: number) => Math.max(2, Math.round(h * (0.4 + effectiveVol * 0.6)));
      setEqHeights([scaled(5), scaled(9), scaled(7), scaled(4)]);
      return;
    }

    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const gain = 0.3 + effectiveVol * 0.7;
      const bar = (phase: number, speed: number, base: number, swing: number) =>
        Math.max(2, Math.min(12, Math.round((base + (Math.sin(t * speed + phase) * 0.5 + 0.5) * swing) * gain)));
      setEqHeights([
        bar(0.0, 5.4, 3, 7.5),
        bar(1.7, 7.1, 3.5, 8.5),
        bar(3.1, 4.8, 3, 8.0),
        bar(4.6, 6.5, 2.5, 7.0),
      ]);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [audioStatus, isMuted, volume, prefersReducedMotion]);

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

  const cancelVolumeFade = useCallback(() => {
    if (fadeRafRef.current !== null) {
      window.cancelAnimationFrame(fadeRafRef.current);
      fadeRafRef.current = null;
    }
  }, []);

  // QOL #68: smooth volume fade helper
  const fadeAudioVolume = useCallback(
    (target: number, durationMs: number, onDone?: () => void) => {
      const audio = audioRef.current;
      cancelVolumeFade();
      const clampedTarget = clampRadioVolume(target);
      if (!audio || durationMs <= 0) {
        if (audio) audio.volume = clampedTarget;
        onDone?.();
        return;
      }
      const startVol = audio.volume;
      if (Math.abs(startVol - clampedTarget) < 0.01) {
        audio.volume = clampedTarget;
        onDone?.();
        return;
      }
      const startTime = performance.now();
      const step = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 2);
        audio.volume = clampRadioVolume(startVol + (clampedTarget - startVol) * eased);
        if (progress < 1) {
          fadeRafRef.current = window.requestAnimationFrame(step);
        } else {
          fadeRafRef.current = null;
          onDone?.();
        }
      };
      fadeRafRef.current = window.requestAnimationFrame(step);
    },
    [cancelVolumeFade]
  );

  // Sync manual volume & mute changes to audio element immediately
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audioStatusRef.current === "loading") return;
    cancelVolumeFade();
    audio.volume = isMuted ? 0 : volume;
  }, [volume, isMuted, cancelVolumeFade]);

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

  // Cleanup audio, timers, fades, and in-flight requests on unmount
  useEffect(() => {
    const audio = audioRef.current;
    return () => {
      fetchAbortRef.current?.abort();
      metadataAbortRef.current?.abort();
      cancelVolumeFade();
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
      }
    };
  }, [cancelVolumeFade]);

  const stopPlayback = useCallback(
    (withFade = true, note?: string) => {
      const seq = (playbackSeqRef.current += 1);
      metadataAbortRef.current?.abort();
      const audio = audioRef.current;
      const finalize = () => {
        if (seq !== playbackSeqRef.current) return;
        if (audio) {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
        }
        setActiveStation(null);
        setAudioStatus("idle");
        setIcyTitle(null);
        setIcyFallbackNote(null);
        if (note) setStatusNote(note);
        autoRetriesRef.current = 0;
      };
      if (withFade && audio && !audio.paused && audio.volume > 0.02) {
        fadeAudioVolume(0, 220, finalize);
      } else {
        cancelVolumeFade();
        finalize();
      }
    },
    [cancelVolumeFade, fadeAudioVolume]
  );

  // QOL #66: best-effort ICY header probe (immediately aborts body so zero stream bytes buffer)
  const probeIcyMetadata = useCallback((station: RadioStation) => {
    metadataAbortRef.current?.abort();
    const controller = new AbortController();
    metadataAbortRef.current = controller;
    setIcyTitle(null);
    setIcyFallbackNote("Checking stream metadata…");

    const timer = window.setTimeout(() => controller.abort(), 3500);
    fetch(station.url, {
      method: "GET",
      headers: { "Icy-MetaData": "1" },
      signal: controller.signal,
    })
      .then((res) => {
        window.clearTimeout(timer);
        if (activeStationRef.current?.stationuuid !== station.stationuuid) {
          controller.abort();
          return;
        }
        const icyName = res.headers.get("icy-name")?.trim();
        const icyDesc = res.headers.get("icy-description")?.trim();
        const icyGenre = res.headers.get("icy-genre")?.trim();
        const bestTitle = icyName || icyDesc || icyGenre || null;
        if (bestTitle) {
          setIcyTitle(bestTitle);
          setIcyFallbackNote("Stream header");
        } else {
          setIcyTitle(null);
          setIcyFallbackNote("Live title not exposed by stream");
        }
        // Abort immediately after inspecting headers so no duplicate audio downloads
        controller.abort();
      })
      .catch(() => {
        window.clearTimeout(timer);
        if (activeStationRef.current?.stationuuid !== station.stationuuid) return;
        setIcyTitle(null);
        setIcyFallbackNote("Live title unavailable (browser CORS)");
      });
  }, []);

  const playStation = useCallback(
    (station: RadioStation, resetRetries = false) => {
      const audio = audioRef.current;
      if (!audio) return;
      const seq = (playbackSeqRef.current += 1);
      if (resetRetries) {
        autoRetriesRef.current = 0;
      }
      hasInteractedRef.current = true;
      setDirectoryError(null);
      setStatusNote(null);
      setIcyTitle(null);
      setIcyFallbackNote(null);

      const wasStreaming =
        (audioStatusRef.current === "playing" || audioStatusRef.current === "loading") &&
        !audio.paused &&
        audio.volume > 0.02;

      setActiveStation(station);
      setAudioStatus("loading");

      const startStream = () => {
        if (seq !== playbackSeqRef.current) return;
        audio.src = station.url;
        audio.volume = 0;
        const playPromise = audio.play();
        if (playPromise && typeof playPromise.catch === "function") {
          playPromise.catch((err: unknown) => {
            if (seq !== playbackSeqRef.current) return;
            if (err && typeof err === "object" && "name" in err && err.name === "AbortError") {
              return;
            }
            if (activeStationRef.current?.stationuuid !== station.stationuuid) {
              return;
            }
            failedIdsRef.current.add(station.stationuuid);
            if (autoRetriesRef.current < MAX_AUTO_FALLBACKS) {
              const list = displayStationsRef.current;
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
      };

      if (wasStreaming) {
        fadeAudioVolume(0, 160, startStream);
      } else {
        cancelVolumeFade();
        startStream();
      }
    },
    [cancelVolumeFade, fadeAudioVolume]
  );

  const handleAudioError = useCallback(() => {
    const current = activeStationRef.current;
    if (!current || audioStatusRef.current === "idle") return;
    failedIdsRef.current.add(current.stationuuid);
    if (autoRetriesRef.current < MAX_AUTO_FALLBACKS) {
      const list = displayStationsRef.current;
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

  // QOL #65: sleep timer countdown interval
  useEffect(() => {
    if (sleepEndsAt === null) {
      setSleepRemainingSec(0);
      return;
    }
    const tick = () => {
      const remaining = Math.ceil((sleepEndsAt - Date.now()) / 1000);
      if (remaining <= 0) {
        setSleepEndsAt(null);
        setSleepMinutes(0);
        setSleepRemainingSec(0);
        if (audioStatusRef.current === "playing" || audioStatusRef.current === "loading") {
          stopPlayback(true, "Paused by sleep timer");
        } else {
          setStatusNote("Sleep timer ended");
        }
      } else {
        setSleepRemainingSec(remaining);
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [sleepEndsAt, stopPlayback]);

  // QOL #71: auto-pause radio when Live Player starts Spotify playback
  useEffect(() => {
    const onPauseRadio = () => {
      if (!prefsRef.current.autoPauseRadioOnSpotify) return;
      if (audioStatusRef.current === "playing" || audioStatusRef.current === "loading") {
        stopPlayback(true, "Paused for Live player");
      }
    };
    window.addEventListener("listening-index:pause-radio", onPauseRadio);
    return () => window.removeEventListener("listening-index:pause-radio", onPauseRadio);
  }, [stopPlayback]);

  const handleSetSleepTimer = (minutes: SleepPresetMinutes) => {
    setSleepMinutes(minutes);
    setStatusNote(null);
    if (minutes === 0) {
      setSleepEndsAt(null);
      setSleepRemainingSec(0);
    } else {
      setSleepEndsAt(Date.now() + minutes * 60_000);
      setSleepRemainingSec(minutes * 60);
    }
  };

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
      stopPlayback(true);
      return;
    }

    if (activeStation && audioStatus === "error") {
      failedIdsRef.current.clear();
      playStation(activeStation, true);
      return;
    }

    if (displayStations.length > 0 && tunedThemeId === activeThemeId) {
      failedIdsRef.current.clear();
      const target = activeStation ?? displayStations[0];
      playStation(target, true);
      return;
    }

    const targetTheme = autoFollowTheme ? activeThemeId : tunedThemeId;
    void fetchThemeStations(targetTheme, { autoplay: true });
  };

  const handleNextStation = useCallback(async () => {
    const targetTheme = autoFollowTheme ? activeThemeId : tunedThemeId;
    let list = displayStationsRef.current;
    if (list.length === 0 || (autoFollowTheme && tunedThemeRef.current !== activeThemeId)) {
      const fetched = await fetchThemeStations(targetTheme, { autoplay: false });
      const customMapped = prefsRef.current.customRadioStations.map(customToRadioStation);
      list = customMapped.length > 0 ? [...customMapped, ...fetched] : fetched;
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
  }, [activeThemeId, autoFollowTheme, fetchThemeStations, playStation]);

  useEffect(() => {
    handleNextStationRef.current = handleNextStation;
  }, [handleNextStation]);

  // QOL #67: keyboard shortcuts (M to mute/unmute, Shift+R for next station)
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      if (document.querySelector('[role="dialog"]')) return;

      if (!event.shiftKey && event.key.toLowerCase() === "m") {
        event.preventDefault();
        setIsMuted((prev) => !prev);
      } else if (event.shiftKey && event.key.toLowerCase() === "r") {
        event.preventDefault();
        void handleNextStationRef.current();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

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

  const handleToggleFavorite = (stationId: string) => {
    updatePrefs((prev) => {
      const exists = prev.favoriteRadioIds.includes(stationId);
      return {
        ...prev,
        favoriteRadioIds: exists
          ? prev.favoriteRadioIds.filter((id) => id !== stationId)
          : [stationId, ...prev.favoriteRadioIds],
      };
    });
  };

  const handleAddCustomStation = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmedName = customName.trim();
    const trimmedUrl = customUrl.trim();
    const trimmedTag = customTag.trim();
    if (!trimmedName) {
      setCustomError("Enter a station name.");
      return;
    }
    if (!isValidStreamUrl(trimmedUrl)) {
      setCustomError("Enter a valid http:// or https:// stream URL.");
      return;
    }
    if (prefs.customRadioStations.length >= MAX_CUSTOM_STATIONS) {
      setCustomError(`Maximum ${MAX_CUSTOM_STATIONS} custom stations saved.`);
      return;
    }
    if (prefs.customRadioStations.some((c) => c.url.toLowerCase() === trimmedUrl.toLowerCase())) {
      setCustomError("That stream URL is already saved.");
      return;
    }

    const entry: CustomRadioStation = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName.slice(0, 60),
      url: trimmedUrl,
      ...(trimmedTag ? { tag: trimmedTag.slice(0, 30) } : {}),
    };

    updatePrefs((prev) => ({
      ...prev,
      customRadioStations: [entry, ...prev.customRadioStations].slice(0, MAX_CUSTOM_STATIONS),
    }));
    setCustomName("");
    setCustomUrl("");
    setCustomTag("");
    setCustomError(null);
    setShowAddForm(false);
  };

  const handleDeleteCustomStation = (stationId: string) => {
    updatePrefs((prev) => ({
      ...prev,
      customRadioStations: prev.customRadioStations.filter((c) => c.id !== stationId),
      favoriteRadioIds: prev.favoriteRadioIds.filter((id) => id !== stationId),
    }));
    if (activeStation?.stationuuid === stationId) {
      stopPlayback(false);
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

  const activePrimaryTag = activeStation?.tags
    ? activeStation.tags.split(",")[0]?.trim() || ""
    : "";

  return (
    <div ref={containerRef} className="sm:relative flex items-center shrink-0">
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => {
          autoRetriesRef.current = 0;
          setAudioStatus("playing");
          const targetVol = isMutedRef.current ? 0 : volumeRef.current;
          fadeAudioVolume(targetVol, 340);
          const current = activeStationRef.current;
          if (current) {
            probeIcyMetadata(current);
          }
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
          title={`${activePreset.label} · ${matchedTag}${sleepEndsAt ? ` · sleep ${formatCountdown(sleepRemainingSec)}` : ""}`}
          className="press focus-ring inline-flex items-center gap-1.5 h-7 px-1.5 sm:px-2 bg-transparent border-0 border-l border-[var(--border-subtle)] cursor-pointer text-left motion-hover min-w-0"
        >
          {audioStatus === "playing" ? (
            <span
              className="radio-eq inline-flex items-end gap-[2px] h-3 shrink-0"
              aria-hidden="true"
            >
              {eqHeights.map((h, idx) => (
                <span
                  key={idx}
                  className={`radio-eq-bar bg-music-accent ${isMuted || volume === 0 ? "opacity-40" : ""}`}
                  style={{
                    height: `${h}px`,
                    animation: "none",
                    transition: prefersReducedMotion ? "none" : "height 90ms linear",
                  }}
                />
              ))}
            </span>
          ) : (
            <Radio
              className={`w-3.5 h-3.5 shrink-0 ${
                audioStatus === "error" ? "text-[#FF6B6B]" : "text-[var(--text-muted)]"
              }`}
            />
          )}
          <span className="hidden sm:inline font-mono text-[11px] text-[var(--foreground)] truncate max-w-[140px] md:max-w-[190px]">
            {pillLabel}
          </span>
          {sleepEndsAt !== null && (
            <span className="hidden md:inline font-mono text-[10px] text-music-accent shrink-0">
              {formatCountdown(sleepRemainingSec)}
            </span>
          )}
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
          title="Next station (Shift+R)"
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
          className="header-radio-popover absolute inset-x-0 top-full sm:left-1/2 sm:-translate-x-1/2 sm:right-auto sm:top-[calc(100%+8px)] z-50 sm:w-[332px] border border-[var(--border-strong)] bg-[var(--surface)] shadow-xl overflow-hidden"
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

          {/* QOL #66: live stream status & ICY metadata readout */}
          {(activeStation || statusNote) && (
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] bg-[var(--surface-inset)]/70 space-y-0.5" aria-live="polite">
              {activeStation ? (
                <>
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                    <span className="inline-flex items-center gap-1.5 text-[var(--foreground)] min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          audioStatus === "playing"
                            ? "bg-music-accent"
                            : audioStatus === "error"
                              ? "bg-[#FF6B6B]"
                              : "bg-[var(--text-subtle)]"
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {icyTitle || activeStation.name}
                      </span>
                    </span>
                    <span className="text-[var(--text-subtle)] shrink-0">
                      {audioStatus === "playing"
                        ? "Live"
                        : audioStatus === "loading"
                          ? "Tuning"
                          : audioStatus === "error"
                            ? "Offline"
                            : "Ready"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 font-mono text-[10px] text-[var(--text-faint)]">
                    <span className="truncate">
                      {activeStation.countrycode || activeStation.country}
                      {activeStation.bitrate ? ` · ${activeStation.bitrate}k` : ""}
                      {activeStation.codec ? ` · ${activeStation.codec}` : ""}
                      {activePrimaryTag ? ` · ${activePrimaryTag}` : ""}
                    </span>
                    {icyFallbackNote && (
                      <span className="shrink-0 text-[var(--text-subtle)]">
                        {icyFallbackNote}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="font-mono text-[10px] text-[var(--text-muted)]">
                  {statusNote}
                </div>
              )}
            </div>
          )}

          {/* Theme follow + sleep timer controls */}
          <div className="px-3 py-2 border-b border-[var(--border-subtle)] space-y-2 bg-[var(--surface-inset)]">
            <div className="flex items-center justify-between gap-2">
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

            {/* QOL #65: sleep timer */}
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[var(--text-muted)]">
                <Clock className="w-3.5 h-3.5 text-[var(--text-subtle)] shrink-0" />
                <span>Sleep timer</span>
                {sleepEndsAt !== null && (
                  <span className="text-music-accent ml-1">
                    {formatCountdown(sleepRemainingSec)}
                  </span>
                )}
              </span>
              <div
                className="inline-flex border border-[var(--border)] overflow-hidden"
                style={{ borderRadius: "var(--theme-radius)" }}
                role="group"
                aria-label="Radio sleep timer"
              >
                {SLEEP_PRESETS.map((m) => {
                  const isActive = sleepMinutes === m && (m === 0 ? sleepEndsAt === null : sleepEndsAt !== null);
                  return (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleSetSleepTimer(m)}
                      className={`font-mono text-[10px] px-1.5 py-0.5 border-0 cursor-pointer motion-hover focus-ring ${
                        isActive
                          ? "bg-[var(--surface)] text-music-accent"
                          : "bg-transparent text-[var(--text-subtle)] hover:text-[var(--foreground)]"
                      }`}
                    >
                      {m === 0 ? "Off" : `${m}m`}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Stations list (favorites pinned to top, custom stations removable) */}
          <div className="max-h-[216px] overflow-y-auto p-1.5 space-y-1">
            {isLoadingStations && displayStations.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="h-[42px] bg-[var(--surface-skeleton)] animate-pulse"
                  style={{ borderRadius: "var(--theme-radius)" }}
                />
              ))
            ) : displayStations.length > 0 ? (
              displayStations.map((station) => {
                const isCurrent = activeStation?.stationuuid === station.stationuuid;
                const isThisPlaying = isCurrent && audioStatus === "playing";
                const isThisLoading = isCurrent && audioStatus === "loading";
                const isFav = favoriteSet.has(station.stationuuid);
                const isCustom = customStationIds.has(station.stationuuid);
                const tagLabel = station.tags ? station.tags.split(",")[0]?.trim() : "";

                return (
                  <div
                    key={station.stationuuid}
                    className={`w-full px-2 py-1.5 border flex items-center gap-1.5 motion-hover ${
                      isCurrent
                        ? "border-music-accent bg-[var(--surface-inset)]"
                        : "border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-inset)]/70 bg-transparent"
                    }`}
                    style={{ borderRadius: "var(--theme-radius)" }}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleFavorite(station.stationuuid)}
                      aria-label={isFav ? `Unpin ${station.name}` : `Pin ${station.name}`}
                      aria-pressed={isFav}
                      title={isFav ? "Unpin favorite" : "Pin to top"}
                      className={`press focus-ring p-0.5 bg-transparent border-0 cursor-pointer shrink-0 motion-hover ${
                        isFav
                          ? "text-music-accent"
                          : "text-[var(--text-dim)] hover:text-[var(--text-muted)]"
                      }`}
                    >
                      <Star className={`w-3.5 h-3.5 ${isFav ? "fill-current" : ""}`} />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent && (audioStatus === "playing" || audioStatus === "loading")) {
                          stopPlayback(true);
                        } else {
                          failedIdsRef.current.delete(station.stationuuid);
                          playStation(station, true);
                        }
                      }}
                      className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer focus-ring flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-sans text-[12px] text-[var(--foreground)] truncate leading-snug">
                          {station.name}
                        </div>
                        <div className="font-mono text-[10px] text-[var(--text-faint)] truncate">
                          {isCustom
                            ? `Custom${tagLabel ? ` · ${tagLabel}` : ""}`
                            : `${station.countrycode || station.country}${station.bitrate ? ` · ${station.bitrate}k` : ""}${station.codec ? ` · ${station.codec}` : ""}`}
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

                    {isCustom && (
                      <button
                        type="button"
                        onClick={() => handleDeleteCustomStation(station.stationuuid)}
                        aria-label={`Delete ${station.name}`}
                        title="Remove custom station"
                        className="press focus-ring p-0.5 bg-transparent border-0 text-[var(--text-dim)] hover:text-[#FF6B6B] cursor-pointer shrink-0 motion-hover"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="font-mono text-[10px] text-[var(--text-subtle)] text-center py-5 px-3">
                {directoryError || "No stations loaded yet."}
              </div>
            )}
          </div>

          {/* QOL #69: add custom station URL form */}
          <div className="px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface)]">
            <button
              type="button"
              onClick={() => {
                setShowAddForm((open) => !open);
                setCustomError(null);
              }}
              aria-expanded={showAddForm}
              className="w-full inline-flex items-center justify-between font-mono text-[10px] text-[var(--text-muted)] hover:text-[var(--foreground)] bg-transparent border-0 p-0 cursor-pointer focus-ring"
            >
              <span className="inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5 text-music-accent" />
                <span>Add custom station</span>
              </span>
              <span className="text-[var(--text-faint)]">
                {prefs.customRadioStations.length}/{MAX_CUSTOM_STATIONS}
              </span>
            </button>

            {showAddForm && (
              <form onSubmit={handleAddCustomStation} className="mt-2 space-y-1.5">
                <input
                  type="text"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="Station name"
                  aria-label="Custom station name"
                  className="w-full px-2 py-1 font-mono text-[11px] bg-[var(--surface-inset)] border border-[var(--border)] text-[var(--foreground)] placeholder:text-[var(--text-faint)] focus-ring"
                  style={{ borderRadius: "var(--theme-radius)" }}
                />
                <input
                  type="url"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://stream.example.com/live.mp3"
                  aria-label="Custom stream URL"
                  className="w-full px-2 py-1 font-mono text-[11px] bg-[var(--surface-inset)] border border-[var(--border)] text-[var(--foreground)] placeholder:text-[var(--text-faint)] focus-ring"
                  style={{ borderRadius: "var(--theme-radius)" }}
                />
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={customTag}
                    onChange={(e) => setCustomTag(e.target.value)}
                    placeholder="Tag (optional)"
                    aria-label="Custom station tag"
                    className="flex-1 min-w-0 px-2 py-1 font-mono text-[11px] bg-[var(--surface-inset)] border border-[var(--border)] text-[var(--foreground)] placeholder:text-[var(--text-faint)] focus-ring"
                    style={{ borderRadius: "var(--theme-radius)" }}
                  />
                  <button
                    type="submit"
                    className="press focus-ring font-mono text-[10px] px-2.5 py-1 border border-music-accent text-music-accent bg-[var(--surface-inset)] hover:bg-transparent cursor-pointer shrink-0 motion-hover"
                    style={{ borderRadius: "var(--theme-radius)" }}
                  >
                    Save
                  </button>
                </div>
                {customError && (
                  <p className="font-mono text-[10px] text-[#FF6B6B]">{customError}</p>
                )}
              </form>
            )}
          </div>

          {/* Volume + Shortcuts + Attribution footer */}
          <div className="px-3 py-2 border-t border-[var(--border-subtle)] bg-[var(--surface-inset)] space-y-1.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                aria-label={isMuted ? "Unmute radio" : "Mute radio"}
                title={isMuted ? "Unmute radio (M)" : "Mute radio (M)"}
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
            <div className="flex items-center justify-between font-mono text-[10px] text-[var(--text-faint)]">
              <span>M mute · Shift+R next</span>
              {prefs.autoPauseRadioOnSpotify && <span>Auto-pauses on Spotify</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
