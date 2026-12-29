import type { RadioStation } from "./atlas-types";
import { normalizeThemeId, type ThemeId } from "./themes";

export interface ThemeRadioPreset {
  label: string;
  subtitle: string;
  primaryTag: string;
  fallbackTags: string[];
}

export const RADIO_VOLUME_STORAGE_KEY = "listening_index_radio_volume";
export const RADIO_AUTO_THEME_STORAGE_KEY = "listening_index_radio_auto_theme";
export const DEFAULT_RADIO_VOLUME = 0.65;

export const THEME_RADIO_PRESETS: Record<ThemeId, ThemeRadioPreset> = {
  terminal: {
    label: "Terminal synth",
    subtitle: "Late-night electronic & synthwave",
    primaryTag: "synthwave",
    fallbackTags: ["electronic", "ambient"],
  },
  cherry: {
    label: "Cherry after dark",
    subtitle: "Late-night hip-hop & neo-soul",
    primaryTag: "hiphop",
    fallbackTags: ["rnb", "soul"],
  },
  sky: {
    label: "Open sky",
    subtitle: "Bright indie & feel-good pop",
    primaryTag: "indie",
    fallbackTags: ["pop", "alternative"],
  },
  violet: {
    label: "Violet beam",
    subtitle: "Slow electronics & soft chill",
    primaryTag: "chillout",
    fallbackTags: ["electronic", "ambient"],
  },
  paper: {
    label: "Liner-note jazz",
    subtitle: "Warm acoustic jazz & cafe tones",
    primaryTag: "jazz",
    fallbackTags: ["chill", "classical"],
  },
  midnight: {
    label: "Midnight cobalt",
    subtitle: "Downtempo electronics for dusk",
    primaryTag: "downtempo",
    fallbackTags: ["electronic", "ambient"],
  },
  phosphor: {
    label: "CRT drift",
    subtitle: "Hazy phosphor ambient & vaporwave",
    primaryTag: "vaporwave",
    fallbackTags: ["ambient", "synthwave"],
  },
  vapor: {
    label: "Vapor dusk",
    subtitle: "Plum-glow vaporwave & dreamwave",
    primaryTag: "vaporwave",
    fallbackTags: ["synthwave", "chillwave"],
  },
  nord: {
    label: "Arctic frost",
    subtitle: "Minimal ambient & glacial soundscapes",
    primaryTag: "ambient",
    fallbackTags: ["chillout", "electronic"],
  },
  atelier: {
    label: "Atelier lounge",
    subtitle: "Late-night piano jazz & velvet soul",
    primaryTag: "jazz",
    fallbackTags: ["soul", "classical"],
  },
  "lofi-rain": {
    label: "Rainy lo-fi",
    subtitle: "Warm beats for rainy windows",
    primaryTag: "lofi",
    fallbackTags: ["ambient", "chillout"],
  },
  "lofi-snow": {
    label: "Snowy ambient",
    subtitle: "Soft piano & frosted stillness",
    primaryTag: "ambient",
    fallbackTags: ["piano", "chillout"],
  },
  "lofi-space": {
    label: "Cosmos drift",
    subtitle: "Deep space ambient & starlight",
    primaryTag: "space",
    fallbackTags: ["ambient", "synthwave"],
  },
  "lofi-nature": {
    label: "Canopy chill",
    subtitle: "Organic acoustic & woodland calm",
    primaryTag: "nature",
    fallbackTags: ["acoustic", "ambient"],
  },
  "lofi-sakura": {
    label: "Sakura beats",
    subtitle: "Soft lo-fi & twilight city pop",
    primaryTag: "lofi",
    fallbackTags: ["city pop", "chillhop"],
  },
  "lofi-train": {
    label: "Night train",
    subtitle: "Sleeper-car jazz & mellow grooves",
    primaryTag: "jazz",
    fallbackTags: ["lofi", "chillout"],
  },
  "lofi-autumn": {
    label: "Autumn grove",
    subtitle: "Golden-hour acoustic & indie folk",
    primaryTag: "acoustic",
    fallbackTags: ["folk", "indie"],
  },
  "lofi-ocean": {
    label: "Midnight tide",
    subtitle: "Rolling chillout & coastal haze",
    primaryTag: "chillout",
    fallbackTags: ["ambient", "downtempo"],
  },
};

export function getThemeRadioPreset(themeId?: string | null): ThemeRadioPreset {
  return THEME_RADIO_PRESETS[normalizeThemeId(themeId)];
}

export function getThemeRadioTags(themeId?: string | null): string[] {
  const preset = getThemeRadioPreset(themeId);
  return [preset.primaryTag, ...preset.fallbackTags];
}

export function clampRadioVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_RADIO_VOLUME;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return Math.round(value * 100) / 100;
}

export function getNextPlayableIndex(
  stations: Pick<RadioStation, "stationuuid">[],
  currentIndex: number,
  failedIds: ReadonlySet<string>
): number {
  const len = stations.length;
  if (len === 0) return -1;
  const start = currentIndex >= 0 && currentIndex < len ? currentIndex : -1;
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (start + offset) % len;
    if (!failedIds.has(stations[idx].stationuuid)) {
      return idx;
    }
  }
  return -1;
}
