"use client";

import { useCallback, useEffect, useState } from "react";
import type { ThemeId } from "./themes";

export type StreamDensity = "comfortable" | "compact";
export type TimestampFormat = "exact" | "relative";
export type SessionGapMinutes = 15 | 30 | 45 | 60;
export type CalendarMetric = "minutes" | "plays" | "artists" | "discoveries";
export type HeatmapPalette = "theme" | "viridis" | "cividis";
export type SpectrumPreset = "bars" | "waveform" | "dots" | "vu";
export type FontPairing = "mono-editorial" | "serif-luxury" | "clean-grotesk" | "terminal";
export type ThemeScheduleMode = "manual" | "system" | "time-of-day";
export type ChartStackMode = "total" | "unique" | "discoveries";

export interface PinnedRange {
  id: string;
  label: string;
  param: string;
}

export interface CustomRadioStation {
  id: string;
  name: string;
  url: string;
  tag?: string;
}

export interface SoundscapeLevels {
  rain: number;
  vinyl: number;
  wind: number;
  cafe: number;
}

export interface RecentSearchItem {
  kind: "track" | "artist" | "album";
  key: string;
  label: string;
  subtitle?: string;
  timestamp: number;
}

export interface QolPrefs {
  pinnedRanges: PinnedRange[];
  streamDensity: StreamDensity;
  timestampFormat: TimestampFormat;
  sessionGapMinutes: SessionGapMinutes;
  sessionNotes: Record<string, string>;
  sessionBookmarks: string[];
  calendarMetric: CalendarMetric;
  streakFreeze: boolean;
  heatmapPalette: HeatmapPalette;
  phaseNotes: Record<string, string>;
  recentSearches: RecentSearchItem[];
  favoriteRadioIds: string[];
  customRadioStations: CustomRadioStation[];
  autoPauseRadioOnSpotify: boolean;
  spectrumPreset: SpectrumPreset;
  spectrumPeakHold: boolean;
  dynamicArtworkTint: boolean;
  miniPlayerCollapsed: boolean;
  themeSchedule: ThemeScheduleMode;
  dayTheme: ThemeId;
  nightTheme: ThemeId;
  backdropIntensity: number; // 0..100
  grainAmount: number; // 0..100
  glassBlur: number; // 0..24
  soundscape: SoundscapeLevels;
  oledMode: boolean;
  fontPairing: FontPairing;
  publicPrivacyMode: boolean;
  chartAvgBaseline: boolean;
  chartStackMode: ChartStackMode;
  comparePreviousPeriod: boolean;
  overviewListLimit: 10 | 25 | 50;
  showHeadline: boolean;
}

export const QOL_PREFS_STORAGE_KEY = "listening_index_qol_prefs_v1";
export const QOL_PREFS_EVENT = "listening-index:qol-prefs-change";

export const DEFAULT_QOL_PREFS: QolPrefs = {
  pinnedRanges: [],
  streamDensity: "comfortable",
  timestampFormat: "exact",
  sessionGapMinutes: 30,
  sessionNotes: {},
  sessionBookmarks: [],
  calendarMetric: "plays",
  streakFreeze: false,
  heatmapPalette: "theme",
  phaseNotes: {},
  recentSearches: [],
  favoriteRadioIds: [],
  customRadioStations: [],
  autoPauseRadioOnSpotify: true,
  spectrumPreset: "bars",
  spectrumPeakHold: true,
  dynamicArtworkTint: false,
  miniPlayerCollapsed: false,
  themeSchedule: "manual",
  dayTheme: "paper",
  nightTheme: "lofi-rain",
  backdropIntensity: 100,
  grainAmount: 100,
  glassBlur: 14,
  soundscape: { rain: 0, vinyl: 0, wind: 0, cafe: 0 },
  oledMode: false,
  fontPairing: "mono-editorial",
  publicPrivacyMode: false,
  chartAvgBaseline: true,
  chartStackMode: "total",
  comparePreviousPeriod: false,
  overviewListLimit: 10,
  showHeadline: true,
};

export function loadQolPrefs(): QolPrefs {
  if (typeof window === "undefined") return DEFAULT_QOL_PREFS;
  try {
    const raw = window.localStorage.getItem(QOL_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_QOL_PREFS;
    const parsed = JSON.parse(raw) as Partial<QolPrefs>;
    return {
      ...DEFAULT_QOL_PREFS,
      ...parsed,
      soundscape: {
        ...DEFAULT_QOL_PREFS.soundscape,
        ...(parsed.soundscape ?? {}),
      },
      pinnedRanges: Array.isArray(parsed.pinnedRanges) ? parsed.pinnedRanges.slice(0, 12) : [],
      sessionNotes: parsed.sessionNotes && typeof parsed.sessionNotes === "object" ? parsed.sessionNotes : {},
      sessionBookmarks: Array.isArray(parsed.sessionBookmarks) ? parsed.sessionBookmarks : [],
      phaseNotes: parsed.phaseNotes && typeof parsed.phaseNotes === "object" ? parsed.phaseNotes : {},
      recentSearches: Array.isArray(parsed.recentSearches) ? parsed.recentSearches.slice(0, 8) : [],
      favoriteRadioIds: Array.isArray(parsed.favoriteRadioIds) ? parsed.favoriteRadioIds : [],
      customRadioStations: Array.isArray(parsed.customRadioStations) ? parsed.customRadioStations.slice(0, 10) : [],
    };
  } catch {
    return DEFAULT_QOL_PREFS;
  }
}

export function saveQolPrefs(next: QolPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(QOL_PREFS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private/restricted browsers.
  }
  window.dispatchEvent(new CustomEvent<QolPrefs>(QOL_PREFS_EVENT, { detail: next }));
}

export function updateQolPrefs(patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)): QolPrefs {
  const prev = loadQolPrefs();
  const next = typeof patch === "function" ? patch(prev) : { ...prev, ...patch };
  saveQolPrefs(next);
  return next;
}

export function applyVisualPrefsToDom(prefs: QolPrefs): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.oled = prefs.oledMode ? "on" : "off";
  root.dataset.fontPairing = prefs.fontPairing;
  root.dataset.privacy = prefs.publicPrivacyMode ? "on" : "off";
  root.dataset.heatmapPalette = prefs.heatmapPalette;
  root.style.setProperty("--qol-backdrop-opacity", String(Math.max(0, Math.min(1, prefs.backdropIntensity / 100))));
  root.style.setProperty("--qol-grain-opacity", String(Math.max(0, Math.min(1, prefs.grainAmount / 100))));
  root.style.setProperty("--qol-glass-blur", `${Math.max(0, Math.min(24, prefs.glassBlur))}px`);
}

export function useQolPrefs(): [QolPrefs, (patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)) => void] {
  const [prefs, setPrefs] = useState<QolPrefs>(DEFAULT_QOL_PREFS);

  useEffect(() => {
    const initial = loadQolPrefs();
    setPrefs(initial);
    applyVisualPrefsToDom(initial);

    const onChange = (ev: Event) => {
      const detail = (ev as CustomEvent<QolPrefs>).detail;
      const next = detail ?? loadQolPrefs();
      setPrefs(next);
      applyVisualPrefsToDom(next);
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === QOL_PREFS_STORAGE_KEY) {
        const next = loadQolPrefs();
        setPrefs(next);
        applyVisualPrefsToDom(next);
      }
    };
    window.addEventListener(QOL_PREFS_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(QOL_PREFS_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const update = useCallback((patch: Partial<QolPrefs> | ((prev: QolPrefs) => QolPrefs)) => {
    const next = updateQolPrefs(patch);
    setPrefs(next);
    applyVisualPrefsToDom(next);
  }, []);

  return [prefs, update];
}
