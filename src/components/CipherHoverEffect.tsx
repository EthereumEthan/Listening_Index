"use client";

import { useEffect } from "react";
import {
  CIPHER_EVENT_NAME,
  collectCipherTextNodes,
  findCipherTarget,
  isCipherEnabled,
  scrambleTextAtProgress,
  type CipherTargetSize,
} from "@/lib/cipher-scramble";

interface ActiveScramble {
  original: string;
  lastWritten: string;
  startTime: number;
  duration: number;
  seed: number;
  frame: number;
  lastFlipTime: number;
  target: Element;
}

const COMPACT_DURATION_MS = 380;
const SECTION_DURATION_MS = 520;
const GLYPH_FLIP_INTERVAL_MS = 34;
const COMPACT_COOLDOWN_MS = 700;
const SECTION_COOLDOWN_MS = 1600;

interface CipherHoverEffectProps {
  /** Root container ID to attach delegated hover listeners to. */
  containerId?: string;
}

/**
 * Delegated hover-decode controller: hovering a section, card, heading, metric
 * cell, or navigation tab briefly masks its text into cryptographic glyphs and
 * decodes it left-to-right back into the exact original string.
 */
export const CipherHoverEffect: React.FC<CipherHoverEffectProps> = ({
  containerId = "music-page-root",
}) => {
  useEffect(() => {
    if (typeof window === "undefined" || typeof document === "undefined") return;

    const root = document.getElementById(containerId) ?? document.body;
    const reducedMotionQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");

    let enabled = isCipherEnabled();
    document.documentElement.dataset.cipher = enabled ? "on" : "off";

    const activeNodes = new Map<Text, ActiveScramble>();
    const activeTargetCounts = new Map<Element, number>();
    const cooldowns = new WeakMap<Element, number>();
    let rafId: number | null = null;
    let seedCounter = 1;

    const decrementTarget = (target: Element) => {
      const next = (activeTargetCounts.get(target) ?? 1) - 1;
      if (next <= 0) {
        activeTargetCounts.delete(target);
        target.removeAttribute("data-cipher-active");
      } else {
        activeTargetCounts.set(target, next);
      }
    };

    const finishNode = (node: Text, state: ActiveScramble, restore: boolean) => {
      activeNodes.delete(node);
      if (restore && node.isConnected && node.nodeValue === state.lastWritten) {
        node.nodeValue = state.original;
      }
      decrementTarget(state.target);
    };

    const cancelAll = (restore: boolean) => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      for (const [node, state] of Array.from(activeNodes.entries())) {
        finishNode(node, state, restore);
      }
    };

    const tick = (now: number) => {
      if (activeNodes.size === 0) {
        rafId = null;
        return;
      }

      for (const [node, state] of Array.from(activeNodes.entries())) {
        // Never fight React if it replaced or removed this node mid-animation.
        if (!node.isConnected || node.nodeValue !== state.lastWritten) {
          finishNode(node, state, false);
          continue;
        }

        const elapsed = now - state.startTime;
        const progress = elapsed / state.duration;

        if (progress >= 1) {
          finishNode(node, state, true);
          continue;
        }

        if (now - state.lastFlipTime < GLYPH_FLIP_INTERVAL_MS) {
          continue;
        }

        state.frame += 1;
        state.lastFlipTime = now;
        const nextText = scrambleTextAtProgress(state.original, progress, {
          seed: state.seed,
          frame: state.frame,
        });
        node.nodeValue = nextText;
        state.lastWritten = nextText;
      }

      if (activeNodes.size > 0) {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };

    const startForTarget = (target: Element, size: CipherTargetSize) => {
      const now = performance.now();
      const cooldownMs = size === "compact" ? COMPACT_COOLDOWN_MS : SECTION_COOLDOWN_MS;
      const last = cooldowns.get(target) ?? 0;
      if (now - last < cooldownMs) return;

      const nodes = collectCipherTextNodes(
        target,
        size === "compact"
          ? { maxNodes: 6, maxChars: 120 }
          : { maxNodes: 14, maxChars: 320 }
      );
      if (nodes.length === 0) return;

      const duration = size === "compact" ? COMPACT_DURATION_MS : SECTION_DURATION_MS;
      let startedAny = false;

      for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        if (activeNodes.has(node)) continue;
        const original = node.nodeValue ?? "";
        if (!original) continue;

        const seed = seedCounter++ + i * 7;
        const initialScrambled = scrambleTextAtProgress(original, 0, {
          seed,
          frame: 0,
        });
        node.nodeValue = initialScrambled;

        activeNodes.set(node, {
          original,
          lastWritten: initialScrambled,
          startTime: now + (size === "section" ? i * 16 : 0),
          duration,
          seed,
          frame: 0,
          lastFlipTime: now,
          target,
        });
        activeTargetCounts.set(target, (activeTargetCounts.get(target) ?? 0) + 1);
        startedAny = true;
      }

      if (startedAny) {
        cooldowns.set(target, now);
        target.setAttribute("data-cipher-active", "true");
        if (rafId === null) {
          rafId = window.requestAnimationFrame(tick);
        }
      }
    };

    const isCurrentThemeLofi = () => {
      const t = document.documentElement.getAttribute("data-theme") ?? "";
      return t.startsWith("lofi-");
    };

    const handlePointerEnter = (event: PointerEvent) => {
      if (!enabled) return;
      if (isCurrentThemeLofi()) return;
      if (event.pointerType === "touch") return;
      if (reducedMotionQuery?.matches) return;

      const match = findCipherTarget(event.target, root);
      if (!match) return;
      startForTarget(match.element, match.size);
    };

    const handleCipherChange = (event: Event) => {
      const detail = (event as CustomEvent<boolean>).detail;
      enabled = typeof detail === "boolean" ? detail : isCipherEnabled();
      document.documentElement.dataset.cipher = enabled ? "on" : "off";
      if (!enabled) cancelAll(true);
    };

    const handleMotionChange = () => {
      if (reducedMotionQuery?.matches) cancelAll(true);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) cancelAll(true);
    };

    root.addEventListener("pointerenter", handlePointerEnter, true);
    window.addEventListener(CIPHER_EVENT_NAME, handleCipherChange);
    reducedMotionQuery?.addEventListener?.("change", handleMotionChange);
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      root.removeEventListener("pointerenter", handlePointerEnter, true);
      window.removeEventListener(CIPHER_EVENT_NAME, handleCipherChange);
      reducedMotionQuery?.removeEventListener?.("change", handleMotionChange);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      cancelAll(true);
    };
  }, [containerId]);

  return null;
};
