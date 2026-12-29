import { test } from "node:test";
import assert from "node:assert/strict";
import {
  THEME_IDS,
  THEME_LIST,
  DUO_THEMES,
  STUDIO_THEMES,
  LOFI_THEMES,
  DEFAULT_THEME_ID,
  normalizeThemeId,
  getThemeDefinition,
  isLofiTheme,
  getThemeEffect,
} from "../src/lib/themes";
import {
  DEFAULT_SITE_CONFIG,
  normalizeSiteConfig,
  generateConfigTsCode,
  areSiteConfigsEqual,
} from "../src/lib/config-utils";
import {
  ATLAS_DOT_GRID,
  ATLAS_GRID_COLS,
  ATLAS_GRID_ROWS,
  ATLAS_COUNTRY_CODES,
  ATLAS_CODE_ALPHABET,
  ATLAS_COUNTRY_META,
} from "../src/lib/atlas-map-data";
import { ATLAS_FALLBACK_DATA } from "../src/lib/atlas-fallback";
import { getRibbonLabels } from "../src/components/listening-view/MetricRibbon";
import { parseModeParam, buildListeningUrlSearch } from "../src/components/listening-view/listening-helpers";
import { presetRange } from "../src/lib/range";

test("themes provide 3 two-tone + 7 studio + 8 lo-fi atmospheric full-palette definitions", () => {
  assert.equal(THEME_IDS.length, 18);
  assert.equal(THEME_LIST.length, 18);
  assert.deepEqual(DUO_THEMES.map((t) => t.id), ["cherry", "sky", "violet"]);
  assert.equal(STUDIO_THEMES.length, 7);
  assert.equal(LOFI_THEMES.length, 8);
  assert.equal(DEFAULT_THEME_ID, "terminal");
  assert.equal(normalizeThemeId("cherry"), "cherry");
  assert.equal(normalizeThemeId("paper"), "paper");
  assert.equal(normalizeThemeId("atelier"), "atelier");
  assert.equal(normalizeThemeId("lofi-rain"), "lofi-rain");
  assert.equal(normalizeThemeId("lofi-sakura"), "lofi-sakura");
  assert.equal(normalizeThemeId("lofi-train"), "lofi-train");
  assert.equal(normalizeThemeId("lofi-autumn"), "lofi-autumn");
  assert.equal(normalizeThemeId("lofi-ocean"), "lofi-ocean");
  assert.equal(normalizeThemeId("nonexistent"), "terminal");
  assert.equal(getThemeDefinition("sky").preview.isLight, true);
  assert.equal(getThemeDefinition("cherry").preview.isLight, false);
  assert.equal(getThemeDefinition("paper").preview.isLight, true);
  assert.equal(getThemeDefinition("atelier").preview.isLight, false);
  assert.equal(getThemeDefinition("midnight").preview.isLight, false);
  assert.equal(getThemeDefinition("lofi-snow").preview.isLight, true);
  assert.equal(isLofiTheme("terminal"), false);
  assert.equal(isLofiTheme("violet"), false);
  assert.equal(isLofiTheme("atelier"), false);
  assert.equal(isLofiTheme("lofi-rain"), true);
  assert.equal(isLofiTheme("lofi-sakura"), true);
  assert.equal(isLofiTheme("lofi-train"), true);
  assert.equal(isLofiTheme("lofi-autumn"), true);
  assert.equal(isLofiTheme("lofi-ocean"), true);
  assert.equal(getThemeEffect("terminal"), null);
  assert.equal(getThemeEffect("atelier"), null);
  assert.equal(getThemeEffect("lofi-rain"), "rain");
  assert.equal(getThemeEffect("lofi-snow"), "snow");
  assert.equal(getThemeEffect("lofi-space"), "space");
  assert.equal(getThemeEffect("lofi-nature"), "nature");
  assert.equal(getThemeEffect("lofi-sakura"), "sakura");
  assert.equal(getThemeEffect("lofi-train"), "train");
  assert.equal(getThemeEffect("lofi-autumn"), "autumn");
  assert.equal(getThemeEffect("lofi-ocean"), "ocean");

  const bgs = new Set(THEME_LIST.map((t) => t.preview.bg));
  assert.equal(bgs.size, 18, "every theme must have a distinct background color");
});

test("config normalization and equality handle theme and listenbrainzUsername", () => {
  const cfg = normalizeSiteConfig({
    theme: "paper",
    listenbrainzUsername: "  sample_listener  ",
  });
  assert.equal(cfg.theme, "paper");
  assert.equal(cfg.listenbrainzUsername, "sample_listener");
  assert.equal(areSiteConfigsEqual(cfg, DEFAULT_SITE_CONFIG), false);

  const code = generateConfigTsCode(cfg);
  assert.match(code, /theme: "paper"/);
  assert.match(code, /listenbrainzUsername: "sample_listener"/);

  const invalid = normalizeSiteConfig({ theme: "invalid" as never });
  assert.equal(invalid.theme, "terminal");
});

test("atlas dot-matrix grid has exact dimensions and valid country codes", () => {
  assert.equal(ATLAS_DOT_GRID.length, ATLAS_GRID_ROWS);
  const validChars = new Set([".", "_", ...ATLAS_CODE_ALPHABET.slice(0, ATLAS_COUNTRY_CODES.length)]);
  for (const row of ATLAS_DOT_GRID) {
    assert.equal(row.length, ATLAS_GRID_COLS);
    for (const ch of row) {
      assert.ok(validChars.has(ch), `unexpected grid char: ${ch}`);
    }
  }
  for (const code of ATLAS_COUNTRY_CODES) {
    const meta = ATLAS_COUNTRY_META[code];
    assert.ok(meta && meta.iso2.length === 2, `missing meta for ${code}`);
    assert.ok(meta.gx >= 0 && meta.gx <= ATLAS_GRID_COLS);
    assert.ok(meta.gy >= 0 && meta.gy <= ATLAS_GRID_ROWS);
  }
});

test("atlas fallback snapshot includes countries, taste neighbors, and co-listening graph", () => {
  assert.ok(ATLAS_FALLBACK_DATA.countries.length >= 25);
  assert.ok(ATLAS_FALLBACK_DATA.neighbors.nodes.length >= 5);
  assert.ok(ATLAS_FALLBACK_DATA.neighbors.edges.length >= 5);
  assert.ok(ATLAS_FALLBACK_DATA.coListening.seeds.length >= 3);
  assert.ok(ATLAS_FALLBACK_DATA.coListening.nodes.length >= 8);
});

test("mode 6 Atlas integrates with URL routing and metric ribbon", () => {
  assert.equal(parseModeParam("6"), 6);
  assert.deepEqual(getRibbonLabels(6), ["Countries", "Global listens", "Artists", "Taste graph"]);
  const qs = buildListeningUrlSearch("", {
    activeMode: 6,
    overviewRange: presetRange("all"),
    profileTarget: null,
    profileRange: presetRange("all"),
  });
  assert.equal(qs, "?mode=6");
});
