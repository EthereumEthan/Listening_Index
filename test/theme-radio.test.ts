import { test } from "node:test";
import assert from "node:assert/strict";
import { THEME_IDS } from "../src/lib/themes";
import {
  THEME_RADIO_PRESETS,
  DEFAULT_RADIO_VOLUME,
  getThemeRadioPreset,
  getThemeRadioTags,
  clampRadioVolume,
  getNextPlayableIndex,
} from "../src/lib/theme-radio";

test("every theme has a live radio mood preset with primary and fallback tags", () => {
  for (const themeId of THEME_IDS) {
    const preset = THEME_RADIO_PRESETS[themeId];
    assert.ok(preset, `missing radio preset for ${themeId}`);
    assert.ok(preset.label.trim().length > 0, `empty label for ${themeId}`);
    assert.ok(preset.subtitle.trim().length > 0, `empty subtitle for ${themeId}`);
    assert.ok(preset.primaryTag.trim().length > 0, `empty primaryTag for ${themeId}`);
    assert.ok(preset.fallbackTags.length >= 1, `missing fallbackTags for ${themeId}`);
  }
  assert.equal(getThemeRadioPreset("lofi-sakura").primaryTag, "lofi");
  assert.equal(getThemeRadioPreset("lofi-train").primaryTag, "jazz");
  assert.equal(getThemeRadioPreset("unknown-theme").primaryTag, THEME_RADIO_PRESETS.terminal.primaryTag);
  assert.deepEqual(getThemeRadioTags("lofi-space"), ["space", "ambient", "synthwave"]);
});

test("clampRadioVolume bounds finite numbers and falls back on NaN", () => {
  assert.equal(clampRadioVolume(-0.4), 0);
  assert.equal(clampRadioVolume(0), 0);
  assert.equal(clampRadioVolume(0.456), 0.46);
  assert.equal(clampRadioVolume(1.5), 1);
  assert.equal(clampRadioVolume(Number.NaN), DEFAULT_RADIO_VOLUME);
});

test("getNextPlayableIndex cycles stations while skipping failed ids", () => {
  const stations = [
    { stationuuid: "s1" },
    { stationuuid: "s2" },
    { stationuuid: "s3" },
  ];
  assert.equal(getNextPlayableIndex([], 0, new Set()), -1);
  assert.equal(getNextPlayableIndex(stations, -1, new Set()), 0);
  assert.equal(getNextPlayableIndex(stations, 0, new Set()), 1);
  assert.equal(getNextPlayableIndex(stations, 2, new Set()), 0);
  assert.equal(getNextPlayableIndex(stations, 0, new Set(["s2"])), 2);
  assert.equal(getNextPlayableIndex(stations, 0, new Set(["s1", "s2", "s3"])), -1);
});
