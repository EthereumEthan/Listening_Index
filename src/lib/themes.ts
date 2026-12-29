/**
 * Full-app theme definitions.
 * Each theme transforms backgrounds, surfaces, borders, ink tones,
 * radii, font personality, subtle textures, and default accent color.
 */

export const THEME_IDS = [
  "terminal",
  "cherry",
  "sky",
  "violet",
  "paper",
  "midnight",
  "phosphor",
  "vapor",
  "nord",
  "atelier",
  "lofi-rain",
  "lofi-snow",
  "lofi-space",
  "lofi-nature",
  "lofi-sakura",
  "lofi-train",
  "lofi-autumn",
  "lofi-ocean",
] as const;

export type ThemeId = (typeof THEME_IDS)[number];

/** "duo" themes are built from two mood colours and a single accent. */
export type ThemeGroup = "duo" | "studio" | "lofi";

export type ThemeEffect = "rain" | "snow" | "space" | "nature" | "sakura" | "train" | "autumn" | "ocean";

export const DEFAULT_THEME_ID: ThemeId = "terminal";

export const THEME_STORAGE_KEY = "listening_index_theme";

export interface ThemePreview {
  bg: string;
  surface: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  radius: string;
  isLight: boolean;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  description: string;
  defaultAccent: string;
  group: ThemeGroup;
  effect?: ThemeEffect;
  effectLabel?: string;
  effectSource?: string;
  /** The two mood colours for the swatch. Defaults to the page and text colours. */
  mood?: readonly [string, string];
  /** Colour at the very top of the page, for the phone's address bar. Defaults to the page background. */
  browserBar?: string;
  preview: ThemePreview;
}

export const THEMES: Record<ThemeId, ThemeDefinition> = {
  terminal: {
    id: "terminal",
    name: "Terminal",
    description: "Pitch-black mono console with razor rules",
    defaultAccent: "#76FF49",
    group: "studio",
    preview: {
      bg: "#080808",
      surface: "#121211",
      border: "#26261F",
      text: "#EDEDE8",
      muted: "#6A6A64",
      accent: "#76FF49",
      radius: "0px",
      isLight: false,
    },
  },
  cherry: {
    id: "cherry",
    name: "Midnight cherry",
    description: "Dark cherry and powder white, lit in amber",
    defaultAccent: "#FECD00",
    group: "duo",
    mood: ["#430107", "#FFEFEF"],
    browserBar: "#36020F",
    preview: {
      bg: "#430107",
      surface: "#5A0B27",
      border: "#8C3A52",
      text: "#FFEFEF",
      muted: "#DDA5B0",
      accent: "#FECD00",
      radius: "8px",
      isLight: false,
    },
  },
  sky: {
    id: "sky",
    name: "Open sky",
    description: "Sky blue and cloud white, with one scarlet",
    defaultAccent: "#D9242C",
    group: "duo",
    mood: ["#0E7BC1", "#FFFFFF"],
    browserBar: "#0B6BB0",
    preview: {
      bg: "#0E7BC1",
      surface: "#F7FAFD",
      border: "#8FC4E6",
      text: "#FFFFFF",
      muted: "#5E9CC4",
      accent: "#F23B42",
      radius: "6px",
      isLight: true,
    },
  },
  violet: {
    id: "violet",
    name: "Violet beam",
    description: "Deep lavender and soft violet, touched with rose",
    defaultAccent: "#F64763",
    group: "duo",
    mood: ["#361968", "#896EDE"],
    browserBar: "#200B45",
    preview: {
      bg: "#361968",
      surface: "#4B2E88",
      border: "#7B62C9",
      text: "#F7F2FF",
      muted: "#A895E2",
      accent: "#F64763",
      radius: "12px",
      isLight: false,
    },
  },
  paper: {
    id: "paper",
    name: "Editorial paper",
    description: "Warm cream liner notes with serif headings",
    defaultAccent: "#C2410C",
    group: "studio",
    preview: {
      bg: "#F6F1E7",
      surface: "#EDE5D6",
      border: "#CFC4B0",
      text: "#1C1915",
      muted: "#6E6557",
      accent: "#C2410C",
      radius: "4px",
      isLight: true,
    },
  },
  midnight: {
    id: "midnight",
    name: "Midnight cobalt",
    description: "Deep navy dusk with crisp electric blue",
    defaultAccent: "#38BDF8",
    group: "studio",
    preview: {
      bg: "#090E1A",
      surface: "#111A2E",
      border: "#22314F",
      text: "#E8EFFA",
      muted: "#7D91B3",
      accent: "#38BDF8",
      radius: "6px",
      isLight: false,
    },
  },
  phosphor: {
    id: "phosphor",
    name: "Amber CRT",
    description: "Warm sepia phosphor with subtle scanlines",
    defaultAccent: "#FF9E2C",
    group: "studio",
    preview: {
      bg: "#0C0906",
      surface: "#16100A",
      border: "#342619",
      text: "#F7DFB6",
      muted: "#9A7E58",
      accent: "#FF9E2C",
      radius: "2px",
      isLight: false,
    },
  },
  vapor: {
    id: "vapor",
    name: "Vapor dusk",
    description: "Plum charcoal glow with magenta highlights",
    defaultAccent: "#FF3B9A",
    group: "studio",
    preview: {
      bg: "#0E0A17",
      surface: "#191229",
      border: "#332550",
      text: "#F2EBFF",
      muted: "#9180B3",
      accent: "#FF3B9A",
      radius: "8px",
      isLight: false,
    },
  },
  nord: {
    id: "nord",
    name: "Arctic frost",
    description: "Cool matte slate with glacial cyan tones",
    defaultAccent: "#88C0D0",
    group: "studio",
    preview: {
      bg: "#1D232E",
      surface: "#262E3C",
      border: "#3B4659",
      text: "#ECEFF4",
      muted: "#8C9AB0",
      accent: "#88C0D0",
      radius: "6px",
      isLight: false,
    },
  },
  atelier: {
    id: "atelier",
    name: "Atelier noir",
    description: "Obsidian lacquer, champagne gold & serif poise",
    defaultAccent: "#C9A96E",
    group: "studio",
    preview: {
      bg: "#070706",
      surface: "#0F0E0B",
      border: "#332B1E",
      text: "#F0E9DC",
      muted: "#9A8F7C",
      accent: "#C9A96E",
      radius: "3px",
      isLight: false,
    },
  },
  "lofi-rain": {
    id: "lofi-rain",
    name: "Rainy high-rise",
    description: "Midnight rain glass, skyline bokeh & lavender mist",
    defaultAccent: "#F0A868",
    group: "lofi",
    effect: "rain",
    effectLabel: "Rain",
    effectSource: "greywen/web-weather",
    preview: {
      bg: "#131B28",
      surface: "#1C2738",
      border: "#344963",
      text: "#ECF1F8",
      muted: "#93AAC6",
      accent: "#F0A868",
      radius: "12px",
      isLight: false,
    },
  },
  "lofi-snow": {
    id: "lofi-snow",
    name: "Snowy cabin",
    description: "Frosted daylight glass with drifting snow",
    defaultAccent: "#B84A5E",
    group: "lofi",
    effect: "snow",
    effectLabel: "Snow",
    effectSource: "greywen/web-weather & cahilfoley/react-snowfall",
    preview: {
      bg: "#DFE8F2",
      surface: "#F2F6FA",
      border: "#B8C9DC",
      text: "#1D2B3A",
      muted: "#576B82",
      accent: "#B84A5E",
      radius: "14px",
      isLight: true,
    },
  },
  "lofi-space": {
    id: "lofi-space",
    name: "Lo-fi cosmos",
    description: "Observatory glass with stars & meteors",
    defaultAccent: "#C8A8FF",
    group: "lofi",
    effect: "space",
    effectLabel: "Space",
    effectSource: "UsmanDevCraft/grok-shooting-stars",
    preview: {
      bg: "#0C0A1E",
      surface: "#171333",
      border: "#332C61",
      text: "#F3EEFF",
      muted: "#A69CD4",
      accent: "#C8A8FF",
      radius: "14px",
      isLight: false,
    },
  },
  "lofi-nature": {
    id: "lofi-nature",
    name: "Forest canopy",
    description: "Mossy dusk glass with fireflies & leaves",
    defaultAccent: "#E6C15A",
    group: "lofi",
    effect: "nature",
    effectLabel: "Nature",
    effectSource: "travishorn/Fireflies & NishikantaRay/seasonalfx",
    preview: {
      bg: "#121E16",
      surface: "#1C2D22",
      border: "#38523E",
      text: "#F3F1E8",
      muted: "#A1B89A",
      accent: "#E6C15A",
      radius: "14px",
      isLight: false,
    },
  },
  "lofi-sakura": {
    id: "lofi-sakura",
    name: "Sakura breeze",
    description: "Clear twilight glass with cherry blossoms",
    defaultAccent: "#FF9EB8",
    group: "lofi",
    effect: "sakura",
    effectLabel: "Sakura",
    effectSource: "drifting sakura petals",
    preview: {
      bg: "#1D1325",
      surface: "#2E1C36",
      border: "#5B3C64",
      text: "#FDF2F6",
      muted: "#C8A6BA",
      accent: "#FF9EB8",
      radius: "16px",
      isLight: false,
    },
  },
  "lofi-train": {
    id: "lofi-train",
    name: "Night train",
    description: "Sleeper-car window with passing twilight",
    defaultAccent: "#F5B971",
    group: "lofi",
    effect: "train",
    effectLabel: "Train",
    effectSource: "sleeper-car parallax",
    preview: {
      bg: "#101726",
      surface: "#1B2438",
      border: "#384A69",
      text: "#F4EFE6",
      muted: "#A3B1C8",
      accent: "#F5B971",
      radius: "14px",
      isLight: false,
    },
  },
  "lofi-autumn": {
    id: "lofi-autumn",
    name: "Autumn grove",
    description: "Amber dusk glass with swirling maple leaves",
    defaultAccent: "#F28B50",
    group: "lofi",
    effect: "autumn",
    effectLabel: "Autumn",
    effectSource: "falling maple leaves",
    preview: {
      bg: "#1F130D",
      surface: "#301E15",
      border: "#5C3926",
      text: "#FAF0E6",
      muted: "#CFA88E",
      accent: "#F28B50",
      radius: "16px",
      isLight: false,
    },
  },
  "lofi-ocean": {
    id: "lofi-ocean",
    name: "Midnight tide",
    description: "Sheer sea glass with moonlit rolling waves",
    defaultAccent: "#6EE7D8",
    group: "lofi",
    effect: "ocean",
    effectLabel: "Ocean",
    effectSource: "moonlit rolling waves",
    preview: {
      bg: "#071A24",
      surface: "#0F2B38",
      border: "#255366",
      text: "#EAF8F7",
      muted: "#8EC0C8",
      accent: "#6EE7D8",
      radius: "16px",
      isLight: false,
    },
  },
};

export const THEME_LIST: ThemeDefinition[] = THEME_IDS.map((id) => THEMES[id]);
export const DUO_THEMES: ThemeDefinition[] = THEME_LIST.filter((t) => t.group === "duo");
export const STUDIO_THEMES: ThemeDefinition[] = THEME_LIST.filter((t) => t.group === "studio");
export const LOFI_THEMES: ThemeDefinition[] = THEME_LIST.filter((t) => t.group === "lofi");

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && (THEME_IDS as readonly string[]).includes(value);
}

export function normalizeThemeId(value: unknown, fallback: ThemeId = DEFAULT_THEME_ID): ThemeId {
  if (isValidThemeId(value)) return value;
  return fallback;
}

export function getThemeDefinition(themeId?: string | null): ThemeDefinition {
  return THEMES[normalizeThemeId(themeId)];
}

export function isLofiTheme(themeId?: string | null): boolean {
  return getThemeDefinition(themeId).group === "lofi";
}

export function getThemeEffect(themeId?: string | null): ThemeEffect | null {
  return getThemeDefinition(themeId).effect ?? null;
}

/** A theme in three colours: two that set the mood, one accent. */
export function themeSwatch(theme: ThemeDefinition): readonly [string, string, string] {
  const [base, light] = theme.mood ?? [theme.preview.bg, theme.preview.text];
  return [base, light, theme.defaultAccent];
}

export function browserBarColor(themeId?: string | null): string {
  const theme = getThemeDefinition(themeId);
  return theme.browserBar ?? theme.preview.bg;
}

const BROWSER_BAR_ID = "active-theme-bar";

export function applyThemeToDom(themeId: ThemeId): void {
  if (typeof document === "undefined") return;
  const resolved = normalizeThemeId(themeId);
  document.documentElement.setAttribute("data-theme", resolved);

  // Browsers read the first theme-color in the head, so ours goes in front of
  // the static one instead of changing a tag React manages.
  let bar = document.getElementById(BROWSER_BAR_ID) as HTMLMetaElement | null;
  if (!bar) {
    bar = document.createElement("meta");
    bar.id = BROWSER_BAR_ID;
    bar.name = "theme-color";
    document.head.prepend(bar);
  }
  bar.content = browserBarColor(resolved);
}

/**
 * Inline script that puts the visitor's saved theme and accent in place before
 * the first paint. Built from the theme list so a new theme is never missed.
 */
export function themeBootScript(): string {
  const bars = Object.fromEntries(THEME_IDS.map((id) => [id, browserBarColor(id)]));
  return `(function(){try{var d=document,r=d.documentElement,b=${JSON.stringify(bars)};var c=localStorage.getItem("listening_index_config");if(c){var a=JSON.parse(c).accentColor;if(a){r.style.setProperty("--music-accent",a,"important");r.style.setProperty("--color-music-accent",a,"important");}}var t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t&&Object.prototype.hasOwnProperty.call(b,t)){r.setAttribute("data-theme",t);}var m=d.createElement("meta");m.id="${BROWSER_BAR_ID}";m.name="theme-color";m.content=b[r.getAttribute("data-theme")]||b.${DEFAULT_THEME_ID};d.head.insertBefore(m,d.head.firstChild);}catch(e){}})();`;
}
