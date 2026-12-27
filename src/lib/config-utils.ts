import { siteConfig } from "@/config";
import { normalizeHex } from "@/lib/color-utils";
import {
  DEFAULT_THEME_ID,
  THEME_STORAGE_KEY,
  applyThemeToDom,
  isValidThemeId,
  normalizeThemeId,
  type ThemeId,
} from "@/lib/themes";

export { applyThemeToDom, isValidThemeId, normalizeThemeId, THEME_STORAGE_KEY, DEFAULT_THEME_ID };
export type { ThemeId };

export interface SiteConfigState {
  title: string;
  ownerName: string;
  accentColor: string;
  theme?: ThemeId;
  listenbrainzUsername?: string;
  siteUrl: string;
  githubUrl: string;
}

const rawSiteConfig = siteConfig as Partial<SiteConfigState> | undefined;

export const DEFAULT_SITE_CONFIG: SiteConfigState = {
  title: rawSiteConfig?.title || "Listening Index",
  ownerName: rawSiteConfig?.ownerName || "Site Owner",
  accentColor: normalizeHex(rawSiteConfig?.accentColor, "#76FF49"),
  theme: normalizeThemeId(rawSiteConfig?.theme, DEFAULT_THEME_ID),
  listenbrainzUsername:
    typeof rawSiteConfig?.listenbrainzUsername === "string"
      ? rawSiteConfig.listenbrainzUsername.trim()
      : "",
  siteUrl: rawSiteConfig?.siteUrl || "",
  githubUrl: rawSiteConfig?.githubUrl || "",
};

/**
 * Normalizes and sanitizes a partial or untrusted site configuration patch,
 * applying clean trimming, theme validation, and color normalization with consistent fallbacks.
 */
export function normalizeSiteConfig(
  patch?: Partial<SiteConfigState> | null,
  base: SiteConfigState = DEFAULT_SITE_CONFIG
): SiteConfigState {
  if (!patch) return { ...base };

  const baseTheme = normalizeThemeId(base.theme, DEFAULT_THEME_ID);
  const baseLbUser = typeof base.listenbrainzUsername === "string" ? base.listenbrainzUsername.trim() : "";

  return {
    title: patch.title !== undefined ? String(patch.title).trim() : base.title,
    ownerName: patch.ownerName !== undefined ? String(patch.ownerName).trim() : base.ownerName,
    accentColor: patch.accentColor ? normalizeHex(patch.accentColor, base.accentColor) : base.accentColor,
    theme: patch.theme !== undefined ? normalizeThemeId(patch.theme, baseTheme) : baseTheme,
    listenbrainzUsername:
      patch.listenbrainzUsername !== undefined
        ? String(patch.listenbrainzUsername).trim().slice(0, 64)
        : baseLbUser,
    siteUrl: patch.siteUrl !== undefined ? String(patch.siteUrl).trim() : base.siteUrl,
    githubUrl: patch.githubUrl !== undefined ? String(patch.githubUrl).trim() : base.githubUrl,
  };
}

/**
 * Compares two site configurations for value equality across all fields.
 */
export function areSiteConfigsEqual(a: SiteConfigState, b: SiteConfigState): boolean {
  return (
    a.title === b.title &&
    a.ownerName === b.ownerName &&
    normalizeHex(a.accentColor) === normalizeHex(b.accentColor) &&
    normalizeThemeId(a.theme, DEFAULT_THEME_ID) === normalizeThemeId(b.theme, DEFAULT_THEME_ID) &&
    (a.listenbrainzUsername || "").trim() === (b.listenbrainzUsername || "").trim() &&
    a.siteUrl === b.siteUrl &&
    a.githubUrl === b.githubUrl
  );
}

/**
 * Generates formatted TypeScript code representing src/config.ts.
 */
export function generateConfigTsCode(config: SiteConfigState): string {
  const theme = normalizeThemeId(config.theme, DEFAULT_THEME_ID);
  const lbUser = (config.listenbrainzUsername || "").trim();
  const extraLines: string[] = [];
  if (theme !== DEFAULT_THEME_ID) {
    extraLines.push(`  theme: ${JSON.stringify(theme)},`);
  }
  if (lbUser) {
    extraLines.push(`  listenbrainzUsername: ${JSON.stringify(lbUser)},`);
  }
  const extra = extraLines.length > 0 ? `\n${extraLines.join("\n")}` : "";
  return `export const siteConfig = {
  title: ${JSON.stringify(config.title)},
  ownerName: ${JSON.stringify(config.ownerName)},
  accentColor: ${JSON.stringify(normalizeHex(config.accentColor))},${extra}
  siteUrl: ${JSON.stringify(config.siteUrl)},
  githubUrl: ${JSON.stringify(config.githubUrl)},
};
`;
}
