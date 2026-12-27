/**
 * Pure helpers and safe DOM utilities for the cryptography hover-decode effect.
 * Text nodes scramble into cipher glyphs on hover and decode left-to-right back
 * to their exact original content without disturbing whitespace, punctuation,
 * or layout structure.
 */

export const CIPHER_STORAGE_KEY = "listening_index_cipher";
export const CIPHER_EVENT_NAME = "listening-index:cipher-change";

/** ASCII cryptographic/hex glyph pool for crisp width stability across fonts. */
export const CIPHER_GLYPHS = "0123456789ABCDEF#$%&*+/<>=?@^~";

const SCRAMBLEABLE_CHAR_RE = /[A-Za-z0-9]/;
const SKIP_TAG_NAMES = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "OPTION",
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "SVG",
  "CANVAS",
  "CODE",
  "PRE",
]);

function hashUnit(index: number, seed: number): number {
  let x = (index + 1) * 374761393 + (seed + 1) * 668265263;
  x = (x ^ (x >> 13)) * 1274126177;
  x = x ^ (x >> 16);
  return ((x >>> 0) % 10000) / 10000;
}

/**
 * Compute scrambled text for a single animation frame.
 * At progress <= 0 every alphanumeric character is masked; at progress >= 1
 * the exact original string is always returned.
 */
export function scrambleTextAtProgress(
  original: string,
  progress: number,
  options?: { seed?: number; frame?: number; rand?: () => number }
): string {
  if (!original || progress >= 1) return original;

  const clamped = Math.max(0, progress);
  const seed = options?.seed ?? 1;
  const frame = options?.frame ?? 0;
  const rand = options?.rand;
  const len = original.length;

  let out = "";
  for (let i = 0; i < len; i++) {
    const ch = original[i];
    if (!SCRAMBLEABLE_CHAR_RE.test(ch)) {
      out += ch;
      continue;
    }

    const pos = len <= 1 ? 0 : i / (len - 1);
    const jitter = hashUnit(i, seed) * 0.14;
    const revealAt = 0.12 + pos * 0.72 + jitter;

    if (clamped >= revealAt) {
      out += ch;
      continue;
    }

    const r = rand ? rand() : hashUnit(i * 31 + frame * 17, seed + frame);
    const glyphIdx = Math.floor(r * CIPHER_GLYPHS.length) % CIPHER_GLYPHS.length;
    out += CIPHER_GLYPHS[glyphIdx];
  }

  return out;
}

export function isCipherEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.localStorage.getItem(CIPHER_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setCipherEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CIPHER_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage quota/privacy failures.
  }
  if (typeof document !== "undefined") {
    document.documentElement.dataset.cipher = enabled ? "on" : "off";
  }
  window.dispatchEvent(new CustomEvent(CIPHER_EVENT_NAME, { detail: enabled }));
}

export type CipherTargetSize = "compact" | "section";

export interface CipherTargetMatch {
  element: Element;
  size: CipherTargetSize;
}

/**
 * Determine whether an event target sits inside a hoverable section or compact
 * interactive element, picking the most specific match within `container`.
 */
export function findCipherTarget(
  eventTarget: EventTarget | null,
  container: Element
): CipherTargetMatch | null {
  if (!(eventTarget instanceof Element)) return null;
  if (!container.contains(eventTarget)) return null;
  if (eventTarget.closest("[data-no-cipher]")) return null;

  // Prefer compact controls/headings first so hovering a tab, metric cell, or
  // heading decodes just that crisp unit.
  const compact = eventTarget.closest(
    [
      'nav[aria-label="Listening index view modes"] button',
      'section[aria-label="Metric ribbon summary"] > div',
      '[role="tablist"] button',
      "h1, h2, h3, h4",
    ].join(", ")
  );
  if (compact && container.contains(compact) && !compact.closest("[data-no-cipher]")) {
    return { element: compact, size: "compact" };
  }

  const section = eventTarget.closest(
    '[data-cipher-section], section, header, footer, article, nav[aria-label], [role="region"]'
  );
  if (section && container.contains(section) && !section.closest("[data-no-cipher]")) {
    return { element: section, size: "section" };
  }

  return null;
}

function shouldSkipElement(el: Element): boolean {
  if (SKIP_TAG_NAMES.has(el.tagName)) return true;
  if (el.getAttribute("contenteditable") === "true") return true;
  if (el.getAttribute("aria-hidden") === "true") return true;
  if (el.hasAttribute("data-no-cipher")) return true;
  if (el.classList.contains("sr-only")) return true;
  if (el.closest("svg, canvas")) return true;
  return false;
}

/**
 * Collect safe, visible text nodes to scramble inside `root`.
 */
export function collectCipherTextNodes(
  root: Element,
  options?: { maxNodes?: number; maxChars?: number }
): Text[] {
  if (typeof document === "undefined" || typeof NodeFilter === "undefined") {
    return [];
  }

  const maxNodes = options?.maxNodes ?? 12;
  const maxChars = options?.maxChars ?? 280;
  const results: Text[] = [];
  let charTotal = 0;

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || shouldSkipElement(parent)) {
        return NodeFilter.FILTER_REJECT;
      }
      if (parent.closest("[data-no-cipher], .sr-only, [aria-hidden='true']")) {
        return NodeFilter.FILTER_REJECT;
      }
      const value = node.nodeValue ?? "";
      if (value.trim().length < 2) {
        return NodeFilter.FILTER_REJECT;
      }
      if (!SCRAMBLEABLE_CHAR_RE.test(value)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current && results.length < maxNodes && charTotal < maxChars) {
    const textNode = current as Text;
    const len = (textNode.nodeValue ?? "").trim().length;
    if (len > 0 && len <= 72) {
      results.push(textNode);
      charTotal += len;
    }
    current = walker.nextNode();
  }

  return results;
}
