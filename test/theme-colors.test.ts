import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DUO_THEMES, THEME_LIST, browserBarColor, themeBootScript, themeSwatch } from "../src/lib/themes";

const root = path.resolve(__dirname, "..");
const appDir = path.join(root, "src/app");
const sheets = Object.fromEntries(
  fs
    .readdirSync(appDir)
    .filter((name) => name.endsWith(".css"))
    .map((name) => [name, fs.readFileSync(path.join(appDir, name), "utf8")]),
);
const allCss = Object.values(sheets).join("\n");

function componentFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return componentFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

const HEX_CLASS =
  /(?<![\w-])((?:[a-z][\w-]*(?:\[[^\]\s"'`]+\])?(?:\/[\w-]+)?:)*)(bg|text|border(?:-[trblxy])?|ring|outline|decoration|divide|placeholder|fill|stroke|from|to|via|caret|shadow|accent)-\[(#[0-9A-Fa-f]{3,8})\](\/\d+)?/g;

test("every hard-coded colour class has a themed counterpart", () => {
  const selectorFor = (className: string) => "." + className.replace(/([^\w-])/g, "\\$1");
  const missing = new Map<string, string>();
  for (const file of componentFiles(path.join(root, "src"))) {
    fs.readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      for (const [className] of line.matchAll(HEX_CLASS)) {
        const selector = selectorFor(className);
        const isMapped = [" ", ":", ",", ")", "\n"].some((end) => allCss.includes(selector + end));
        if (!isMapped && !missing.has(className)) {
          missing.set(className, `${path.relative(root, file)}:${i + 1}`);
        }
      }
    });
  }
  assert.deepEqual(
    [...missing].map(([className, where]) => `${className} at ${where}`),
    [],
    "Add the class to theme-remap.css, or use a theme variable, so it does not stay dark in light themes",
  );
});

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The solid colours a theme defines in its first block. */
function tokensOf(themeId: string): Record<string, string> {
  const block = sheets["duo-themes.css"].match(new RegExp(`html\\[data-theme="${themeId}"\\] \\{([^}]*)\\}`))?.[1];
  assert.ok(block, `duo-themes.css defines ${themeId}`);
  return Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*(#[0-9A-Fa-f]{6});/g)].map((m) => [m[1], m[2]]));
}

const SURFACES = ["--background", "--surface", "--surface-alt", "--surface-inset"];
const READING_INKS = ["--foreground", "--text-secondary", "--text-muted", "--text-subtle", "--text-faint"];

for (const theme of DUO_THEMES) {
  test(`${theme.name}: text is readable on every surface`, () => {
    const token = tokensOf(theme.id);
    const failures: string[] = [];
    for (const surface of SURFACES) {
      for (const ink of READING_INKS) {
        const ratio = contrast(token[ink], token[surface]);
        if (ratio < 4.5) failures.push(`${ink} on ${surface}: ${ratio.toFixed(2)}`);
      }
      // Decorative and disabled marks only
      const dim = contrast(token["--text-dim"], token[surface]);
      if (dim < 3) failures.push(`--text-dim on ${surface}: ${dim.toFixed(2)}`);
    }
    assert.deepEqual(failures, []);
  });

  test(`${theme.name}: the accent stands out from both mood colours`, () => {
    const token = tokensOf(theme.id);
    assert.ok(contrast(theme.defaultAccent, token["--background"]) >= 4.5, "accent text on the page");
    assert.ok(contrast(token["--data-ink"], token["--background"]) >= 3, "bars and maps on the page");
    const [base, light, accent] = themeSwatch(theme);
    assert.equal(accent, theme.defaultAccent);
    assert.equal(new Set([base, light, accent]).size, 3);
  });
}

test("true-black mode never reaches a light theme", () => {
  const selectors = sheets["globals.css"].match(/html\[data-oled="on"\][^{]*\{/g) ?? [];
  assert.ok(selectors.length > 0);
  for (const theme of THEME_LIST.filter((t) => t.preview.isLight)) {
    for (const selector of selectors) {
      assert.ok(selector.includes(`[data-theme="${theme.id}"]`), `${theme.id} is left out of ${selector}`);
    }
  }
});

test("light themes get dark inks for errors and accent text", () => {
  const rule = sheets["theme-remap.css"].match(/([^}]*)\{\s*--danger: #B42318;/)?.[1] ?? "";
  for (const theme of THEME_LIST.filter((t) => t.preview.isLight)) {
    assert.ok(rule.includes(`html[data-theme="${theme.id}"]`), theme.id);
  }
});

test("the script that runs before first paint knows every theme", () => {
  const script = themeBootScript();
  for (const theme of THEME_LIST) {
    assert.ok(script.includes(`"${theme.id}":"${browserBarColor(theme.id)}"`), theme.id);
  }
  assert.doesNotThrow(() => new Function(script));
});

test("the page loads the theme sheets after the base sheet they override", () => {
  const layout = fs.readFileSync(path.join(appDir, "layout.tsx"), "utf8");
  const order = [...layout.matchAll(/import "\.\/([\w-]+\.css)"/g)].map((m) => m[1]);
  assert.deepEqual(order, ["globals.css", "theme-remap.css", "duo-themes.css", "stage.css"]);
});
